use anyhow::{anyhow, bail, Result};
use reqwest::header::{COOKIE, REFERER, USER_AGENT};

use crate::model::BrowserCookie;

const MAX_TORRENT_BYTES: usize = 16 << 20;

pub fn access_problem(
    status: u16,
    cf_mitigated: Option<&str>,
    retry_after: Option<&str>,
) -> Option<String> {
    if cf_mitigated.is_some_and(|v| v.eq_ignore_ascii_case("challenge")) {
        return Some("the site asks for a browser check. Open the site in your browser, complete the check, then try again".into());
    }
    match status {
        429 => Some(
            match retry_after.and_then(|r| r.trim().parse::<u64>().ok()) {
                Some(secs) => {
                    format!("the site limits requests right now. Try again in {secs} seconds")
                }
                None => "the site limits requests right now. Try again later".into(),
            },
        ),
        401 | 403 => Some(
            "the site refused the request. Sign in on the site in your browser, then try again"
                .into(),
        ),
        404 | 410 => Some("the torrent file was not found on the site".into()),
        s if s >= 400 => Some(format!("the site answered with HTTP {s}")),
        _ => None,
    }
}

pub async fn fetch_torrent_bytes(
    client: &reqwest::Client,
    url: &str,
    cookies: &[BrowserCookie],
    referrer: Option<&str>,
    user_agent: Option<&str>,
) -> Result<Vec<u8>> {
    let mut r = client.get(url);
    if let Some(cookie) = super::cookie_header(cookies, url) {
        r = r.header(COOKIE, cookie);
    }
    if let Some(referrer) = referrer.filter(|r| r.starts_with("http")) {
        r = r.header(REFERER, referrer);
    }
    if let Some(ua) = user_agent.filter(|u| !u.is_empty()) {
        r = r.header(USER_AGENT, ua);
    }
    let resp = r
        .send()
        .await
        .map_err(|e| anyhow!("could not reach the site: {e}"))?;
    let header = |name: &str| {
        resp.headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string)
    };
    if let Some(problem) = access_problem(
        resp.status().as_u16(),
        header("cf-mitigated").as_deref(),
        header("retry-after").as_deref(),
    ) {
        bail!(problem);
    }
    let html = header("content-type").is_some_and(|t| t.to_ascii_lowercase().contains("text/html"));
    if resp
        .content_length()
        .is_some_and(|l| l as usize > MAX_TORRENT_BYTES)
    {
        bail!("the torrent file is too large");
    }
    let bytes = resp.bytes().await?;
    if bytes.len() > MAX_TORRENT_BYTES {
        bail!("the torrent file is too large");
    }
    if crate::trackers::Bencode::parse(&bytes).is_some_and(|b| b.get("info").is_some()) {
        return Ok(bytes.to_vec());
    }
    if html || bytes.trim_ascii_start().starts_with(b"<") {
        bail!("the site returned a page instead of a torrent file. Sign in on the site in your browser, then try again");
    }
    bail!("the link did not return a torrent file")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn access_problems_are_told_apart() {
        assert!(access_problem(403, Some("challenge"), None)
            .unwrap()
            .contains("browser check"));
        assert!(access_problem(429, None, Some("30"))
            .unwrap()
            .contains("30 seconds"));
        assert!(access_problem(429, None, None).unwrap().contains("later"));
        assert!(access_problem(403, None, None).unwrap().contains("Sign in"));
        assert!(access_problem(404, None, None)
            .unwrap()
            .contains("not found"));
        assert!(access_problem(200, None, None).is_none());
    }
}
