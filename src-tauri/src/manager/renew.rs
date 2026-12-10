//! Expired links that come back to life.
//!
//! Many sites hand out file links that only work for a while (a token in the query, a signed CDN
//! address). When such a link dies in the middle of a download, Segirt tries, in order:
//!  1. the link the browser was first given, before redirects: asking it again usually redirects to a
//!     fresh signed address;
//!  2. the page the download came from: the same file is looked up among its links and checked by size;
//!  3. the user: the download waits ("link expired"), and when the browser sends the same file again
//!     (same name and size), it continues the waiting download from where it stopped instead of
//!     starting a new one.

use std::sync::Arc;

use reqwest::header::HeaderMap;

use super::Manager;
use crate::model::{AddRequest, DownloadRecord, Kind, Status};

/// Candidate links on the page that are checked at most.
const MAX_CANDIDATES: usize = 6;

/// The file name a link points at, decoded and lower-case ("Report%202026.pdf" -> "report 2026.pdf").
fn link_name(url: &str) -> Option<String> {
    crate::util::filename_from_url(url).map(|n| n.to_lowercase())
}

/// A link without its query and fragment: the same file under a fresh token has the same address.
fn address(url: &str) -> Option<String> {
    let u = url::Url::parse(url).ok()?;
    Some(format!("{}{}", u.host_str()?.trim_start_matches("www."), u.path()).to_lowercase())
}

/// Links on the source page that may be the same file as `rec`, best first.
pub(crate) fn candidates(rec: &DownloadRecord, links: &[String]) -> Vec<String> {
    let names: Vec<String> = [Some(rec.name.to_lowercase()), link_name(&rec.url)]
        .into_iter()
        .flatten()
        .filter(|n| !n.is_empty())
        .collect();
    let addr = address(&rec.url);
    let mut scored: Vec<(u8, &String)> = links
        .iter()
        .filter(|l| crate::util::web_link(l) && !crate::model::same_link(l, &rec.url))
        .filter_map(|l| {
            let same_addr = addr.is_some() && address(l) == addr;
            let same_name = link_name(l).is_some_and(|n| names.contains(&n));
            match (same_addr, same_name) {
                (true, _) => Some((0, l)),
                (false, true) => Some((1, l)),
                _ => None,
            }
        })
        .collect();
    scored.sort_by_key(|(rank, _)| *rank);
    scored
        .into_iter()
        .map(|(_, l)| l.clone())
        .take(MAX_CANDIDATES)
        .collect()
}

/// Whether a stalled download and a newly sent one are the same file.
pub(crate) fn same_file(rec: &DownloadRecord, name: &str, total: Option<u64>, url: &str) -> bool {
    let name = name.trim().to_lowercase();
    if name.is_empty() || rec.name.to_lowercase() != name {
        return false;
    }
    match (rec.total, total) {
        (Some(a), Some(b)) => a == b,
        // Without sizes, only a link to the same address counts.
        _ => address(&rec.url).is_some() && address(&rec.url) == address(url),
    }
}

/// Whether `url` serves the file `rec` was downloading (same size, not a web page).
async fn serves_same_file(
    client: &reqwest::Client,
    headers: &HeaderMap,
    url: &str,
    rec: &DownloadRecord,
) -> bool {
    let mut headers = headers.clone();
    // The record's cookies and login belong to its own site; a link found on
    // some page may point anywhere.
    crate::engine::keep_credentials_on_origin(&mut headers, &rec.url, url);
    let Ok(probe) = crate::engine::probe_with_fallback(client, url, &mut headers).await else {
        return false;
    };
    let page = probe
        .content_type
        .as_deref()
        .is_some_and(|c| c.starts_with("text/html"));
    !page && (rec.total.is_none() || probe.total == rec.total)
}

/// A working link to the same file: the original link before redirects, else a matching link on
/// the page the download came from.
pub(crate) async fn fresh_link(
    client: &reqwest::Client,
    headers: &HeaderMap,
    rec: &DownloadRecord,
) -> Option<String> {
    let mut tries: Vec<String> = Vec::new();
    if let Some(src) = rec.source_url.clone() {
        if !crate::model::same_link(&src, &rec.url) {
            tries.push(src);
        }
    }
    if let Some(page) = rec
        .referrer
        .clone()
        .filter(|p| crate::util::web_link(p) && !crate::model::same_link(p, &rec.url))
    {
        let mut page_headers = headers.clone();
        crate::engine::keep_credentials_on_origin(&mut page_headers, &rec.url, &page);
        if let Ok((base, _, html)) =
            crate::crawl::fetch_html(client, &page, page_headers, 20).await
        {
            let (_, found) = crate::crawl::extract(&base, &html);
            let links: Vec<String> = found.into_iter().map(|f| f.url).collect();
            tries.extend(candidates(rec, &links));
        }
    }
    let has_login = !rec.login_user.is_empty();
    for url in tries {
        // A per-download login would be sent to whatever host the record
        // points at next, so it never moves to another site.
        if has_login && crate::engine::cross_origin(&rec.url, &url) {
            continue;
        }
        if serves_same_file(client, headers, &url, rec).await {
            return Some(url);
        }
    }
    None
}

impl Manager {
    /// Looks for a working link to the same file; on success the record points at it.
    pub(super) async fn renew_link(self: &Arc<Self>, id: &str) -> bool {
        let Ok(rec) = self.record(id) else {
            return false;
        };
        if rec.kind != Kind::Http {
            return false;
        }
        let client = self.http.read().clone();
        let headers = self.request_headers(&rec);
        let Some(url) = fresh_link(&client, &headers, &rec).await else {
            return false;
        };
        tracing::info!("{}: renewed an expired link", rec.name);
        let moved = crate::engine::cross_origin(&rec.url, &url);
        self.with_entry(id, |e| {
            if moved {
                // Browser cookies were captured for the old site only.
                e.rec.cookie_header = None;
            }
            e.rec.url = url.clone();
            e.rec.link_expired = false;
        });
        self.mark_dirty();
        true
    }

    /// When the browser sends a file that a download is waiting for (its link expired, or it
    /// failed part-way), that download takes the new link and continues; returns its id.
    pub async fn adopt(self: &Arc<Self>, req: &AddRequest) -> Option<String> {
        if !matches!(req.kind.as_deref(), None | Some("auto" | "http")) || req.archive.is_some() {
            return None;
        }
        let url = req.url.trim().to_string();
        let name = req
            .filename
            .clone()
            .filter(|f| !f.trim().is_empty())
            .or_else(|| crate::util::filename_from_url(&url))?;
        let id = {
            let entries = self.entries.lock();
            entries
                .iter()
                .filter(|e| e.rec.kind == Kind::Http && e.rec.status != Status::Completed)
                .filter(|e| {
                    e.rec.link_expired || (e.rec.status == Status::Failed && e.rec.downloaded > 0)
                })
                .find(|e| same_file(&e.rec, &name, req.total, &url))
                .map(|e| e.rec.id.clone())?
        };
        let cookies = super::cookie_header(&req.cookies, &url);
        self.with_entry(&id, |e| {
            e.rec.url = url.clone();
            e.rec.source_url = req
                .source_url
                .clone()
                .filter(|s| crate::util::web_link(s) && !crate::model::same_link(s, &url));
            if req.referrer.is_some() {
                e.rec.referrer = req.referrer.clone();
            }
            if req.user_agent.is_some() {
                e.rec.user_agent = req.user_agent.clone();
            }
            if cookies.is_some() {
                e.rec.cookie_header = cookies.clone();
            }
            e.rec.link_expired = false;
            e.rec.error = None;
            e.rec.mirror_tries = 0;
        });
        self.mark_dirty();
        let (name, done, total) = self
            .with_entry(&id, |e| (e.rec.name.clone(), e.rec.downloaded, e.rec.total))
            .unwrap_or_default();
        tracing::info!("{name}: the browser sent it again, continuing the waiting download");
        if let Err(e) = self.resume(&id).await {
            tracing::warn!("could not continue {name}: {e:#}");
            return None;
        }
        let at = total
            .filter(|t| *t > 0)
            .map(|t| format!(" ({}%)", done * 100 / t))
            .unwrap_or_default();
        self.notify(Some(&id), "continued", &format!("{name}{at}"));
        Some(id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rec(url: &str, name: &str, total: Option<u64>) -> DownloadRecord {
        DownloadRecord {
            name: name.into(),
            total,
            ..crate::manager::blank_record_for_tests(url)
        }
    }

    #[test]
    fn finds_the_same_file_among_the_page_links() {
        let r = rec(
            "https://cdn.example.com/files/report.pdf?token=old&exp=1",
            "report.pdf",
            Some(10),
        );
        let links = vec![
            "https://example.com/about".to_string(),
            "https://other.example.net/dl/report.pdf?t=9".to_string(),
            "https://cdn.example.com/files/report.pdf?token=new&exp=2".to_string(),
            "https://cdn.example.com/files/report.pdf?token=old&exp=1".to_string(),
            "https://cdn.example.com/files/other.pdf?token=new".to_string(),
        ];
        assert_eq!(
            candidates(&r, &links),
            vec![
                "https://cdn.example.com/files/report.pdf?token=new&exp=2".to_string(),
                "https://other.example.net/dl/report.pdf?t=9".to_string(),
            ]
        );
    }

    #[test]
    fn recognizes_a_download_sent_again() {
        let r = rec(
            "https://cdn.example.com/a/movie.mkv?sig=old",
            "movie.mkv",
            Some(500),
        );
        assert!(same_file(
            &r,
            "Movie.mkv",
            Some(500),
            "https://elsewhere.example/x?sig=new"
        ));
        assert!(!same_file(
            &r,
            "movie.mkv",
            Some(501),
            "https://cdn.example.com/a/movie.mkv"
        ));
        assert!(!same_file(
            &r,
            "film.mkv",
            Some(500),
            "https://cdn.example.com/a/movie.mkv"
        ));
        let unknown = rec(
            "https://cdn.example.com/a/movie.mkv?sig=old",
            "movie.mkv",
            None,
        );
        assert!(same_file(
            &unknown,
            "movie.mkv",
            None,
            "https://cdn.example.com/a/movie.mkv?sig=new"
        ));
        assert!(!same_file(
            &unknown,
            "movie.mkv",
            None,
            "https://elsewhere.example/movie.mkv"
        ));
    }

    #[tokio::test]
    async fn gets_a_fresh_link_from_the_source_page() {
        use axum::{extract::Query, response::IntoResponse, routing::get, Router};
        use std::collections::HashMap;
        async fn file(Query(q): Query<HashMap<String, String>>) -> axum::response::Response {
            if q.get("token").map(String::as_str) == Some("new") {
                ([("content-type", "application/octet-stream")], "data").into_response()
            } else {
                (axum::http::StatusCode::FORBIDDEN, "expired").into_response()
            }
        }
        async fn page() -> axum::response::Html<&'static str> {
            axum::response::Html(
                r#"<a href="/files/other.zip?token=new">x</a> <a href="/files/data.bin?token=new">Download</a>"#,
            )
        }
        let app = Router::new()
            .route("/files/data.bin", get(file))
            .route("/page", get(page));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

        let mut r = rec(
            &format!("http://{addr}/files/data.bin?token=old"),
            "data.bin",
            Some(4),
        );
        r.referrer = Some(format!("http://{addr}/page"));
        let client = reqwest::Client::new();
        assert_eq!(
            fresh_link(&client, &HeaderMap::new(), &r).await,
            Some(format!("http://{addr}/files/data.bin?token=new"))
        );
        // A different size on the page means it is not the same file.
        r.total = Some(5);
        assert_eq!(fresh_link(&client, &HeaderMap::new(), &r).await, None);
    }
}
