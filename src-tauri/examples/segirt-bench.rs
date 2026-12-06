//! Measures one download with the Segirt engine and prints a JSON line.
//!
//! segirt-bench <url> <out-file> [--threads N] [--no-grow] [--no-fast-start] [--prewarm] [--closed-ranges]
//!              [--stop-after BYTES] [--state STATE.json] [--state-every-ms N] [--resume]
//!
//! --state names the file that holds the saved segments, validator and size;
//! --resume continues from it; --state-every-ms keeps it current while running,
//! like the app persisting downloads.json, so a killed run can be resumed.
use std::path::PathBuf;
use std::time::Duration;

fn main() -> anyhow::Result<()> {
    let mut args = std::env::args().skip(1);
    let url = args.next().expect("url");
    let out = PathBuf::from(args.next().expect("out file"));
    let mut opts = segirt_lib::bench::BenchOptions {
        url,
        out: out.clone(),
        threads: 8,
        grow: true,
        fast_start: true,
        stop_after: 0,
        resume: None,
        state_file: None,
        prewarm: false,
        closed_ranges: false,
    };
    let mut state: Option<PathBuf> = None;
    let mut every = Duration::from_secs(3600);
    let mut resume = false;
    while let Some(a) = args.next() {
        match a.as_str() {
            "--threads" => opts.threads = args.next().unwrap().parse()?,
            "--no-grow" => opts.grow = false,
            "--no-fast-start" => opts.fast_start = false,
            "--prewarm" => opts.prewarm = true,
            "--closed-ranges" => opts.closed_ranges = true,
            "--stop-after" => opts.stop_after = args.next().unwrap().parse()?,
            "--state" => state = Some(PathBuf::from(args.next().unwrap())),
            "--state-every-ms" => every = Duration::from_millis(args.next().unwrap().parse()?),
            "--resume" => resume = true,
            other => anyhow::bail!("unknown option {other}"),
        }
    }
    if let Some(path) = &state {
        if resume {
            opts.resume = Some(serde_json::from_str(&std::fs::read_to_string(path)?)?);
        }
        opts.state_file = Some((path.clone(), every));
    }
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build()?;
    let r = rt.block_on(segirt_lib::bench::download(opts))?;
    let sha = if r.finished { segirt_lib::bench::sha256_file(&out)? } else { String::new() };
    println!(
        "{}",
        serde_json::json!({
            "probe_ms": r.probe_ms,
            "first_byte_ms": r.first_byte_ms,
            "total_ms": r.total_ms,
            "bytes": r.bytes,
            "resumable": r.resumable,
            "peak_connections": r.peak_connections,
            "finished": r.finished,
            "restarted": r.restarted,
            "sha256": sha
        })
    );
    Ok(())
}
