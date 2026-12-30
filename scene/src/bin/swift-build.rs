//! Host-side scheduler for the Swift-to-WASI build. No package manifest,
//! shell expression or build step from the input project is executed here.
use std::env;
use std::ffi::OsString;
use std::fs::{self, File};
use std::io::{self, Error, ErrorKind};
use std::os::fd::AsRawFd;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use std::sync::mpsc;
use std::thread;

type Result<T> = io::Result<T>;

fn complete(file: &Path) -> bool {
    file.metadata().is_ok_and(|m| m.is_file() && m.len() != 0)
}

fn swift(command: &mut Command) -> Result<()> {
    let status = command.status()?;
    if status.success() {
        Ok(())
    } else {
        Err(Error::other(format!(
            "Swift compilation exited with {status}"
        )))
    }
}

// The toolchain is shared across the editor, export CLI and test processes.
// Kernel locks are released even if the owner is stopped during a build.
fn lock(file: &File) -> Result<()> {
    extern "C" {
        fn flock(fd: i32, operation: i32) -> i32;
    }
    const LOCK_EX: i32 = 2; // Darwin and Linux
    loop {
        // SAFETY: file owns a valid descriptor for the entire call.
        if unsafe { flock(file.as_raw_fd(), LOCK_EX) } == 0 {
            return Ok(());
        }
        let err = Error::last_os_error();
        if err.kind() != ErrorKind::Interrupted {
            return Err(err);
        }
    }
}

fn bridge(cache: &Path, work: &Path, compiler: &[OsString]) -> Result<()> {
    fs::create_dir_all(cache)?;
    let owner = File::create(cache.join(".lock"))?;
    lock(&owner)?;
    let module = cache.join("SwiftUI.swiftmodule");
    let object = cache.join("SwiftUI.o");
    if complete(&object) && complete(&module) {
        return Ok(());
    }
    swift(Command::new(&compiler[0]).args(&compiler[1..]))?;
    if !complete(&work.join("SwiftUI.swiftmodule")) || !complete(&work.join("SwiftUI.o")) {
        return Err(Error::other(
            "SwiftUI build did not produce a complete module",
        ));
    }
    fs::rename(work.join("SwiftUI.swiftmodule"), module)?;
    // Publish the object last. The fast path requires both files.
    fs::rename(work.join("SwiftUI.o"), object)
}

struct Job {
    name: String,
    dependencies: Vec<usize>,
}

fn plan(source: &str) -> Result<Vec<Job>> {
    let mut jobs: Vec<Job> = Vec::new();
    for line in source.lines() {
        let mut words = line.split_ascii_whitespace();
        let name = words
            .next()
            .ok_or_else(|| Error::other("Empty module name"))?;
        if !(name == "_NumericsShims"
            || (name.len() <= 64
                && name.as_bytes()[0].is_ascii_alphabetic()
                && name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')))
            || jobs.iter().any(|job| job.name == name)
        {
            return Err(Error::other("Invalid or duplicate module name"));
        }
        let mut dependencies = Vec::new();
        for dep in words {
            let index = jobs
                .iter()
                .position(|job| job.name == dep)
                .ok_or_else(|| Error::other("Missing or out-of-order module dependency"))?;
            dependencies.push(index);
        }
        jobs.push(Job {
            name: name.to_owned(),
            dependencies,
        });
    }
    if jobs.is_empty() {
        return Err(Error::other("Empty Swift module plan"));
    }
    Ok(jobs)
}

fn library(root: &Path, key: &str, compiler: &[OsString], i: usize, job: &Job) -> Result<()> {
    let name = &job.name;
    let folder = root.join("Libraries").join(format!("{i:02}.{name}"));
    let output = root.join("Modules").join(name);
    let module = output.with_extension("swiftmodule");
    let object = output.with_extension("o");
    let cached = complete(&module)
        && complete(&object)
        && fs::read_to_string(output.with_extension("cached"))
            .as_deref()
            .ok()
            == Some(key);
    if !cached {
        let mut files = Vec::new();
        for item in fs::read_dir(&folder)? {
            let file = item?.path();
            if file.extension().is_some_and(|ext| ext == "swift") {
                files.push(file);
            }
        }
        if files.is_empty() {
            return Err(Error::other(format!("No Swift sources for {name}")));
        }
        files.sort_unstable();
        let mut command = Command::new(&compiler[0]);
        command.args(&compiler[1..]);
        if folder.join("fast-preview").is_file() {
            command.arg("-Onone");
        }
        // No manifest evaluation. Select the systemLibrary entry point
        // and enable only features compiled into our SQLite amalgamation.
        if name == "GRDB" && folder.join("system-sqlite").is_file() {
            command.args([
                "-D", "SWIFT_PACKAGE", "-D", "GRDBCUSTOMSQLITE", "-D", "SQLITE_ENABLE_FTS5",
            ]);
        }
        swift(
            command
                .args([
                    "-enable-testing",
                    "-module-name",
                    name,
                    "-emit-module",
                    "-emit-module-path",
                ])
                .arg(&module)
                .arg("-c")
                .args(files)
                .arg("-o")
                .arg(&object),
        )?;
    }
    // Only successful pairs enter the editor's private cache.
    fs::write(output.with_extension("bridge"), key)
}

fn schedule(
    jobs: &[Job],
    limit: usize,
    run: impl Fn(usize, &Job) -> Result<()> + Sync,
) -> Result<()> {
    let mut started = vec![false; jobs.len()];
    let mut finished = vec![false; jobs.len()];
    let mut active = 0;
    let mut remaining = jobs.len();
    let run = &run;
    thread::scope(|scope| {
        let (tx, rx) = mpsc::channel();
        while remaining > 0 {
            for (i, job) in jobs.iter().enumerate() {
                if active == limit {
                    break;
                }
                if started[i] || !job.dependencies.iter().all(|&dep| finished[dep]) {
                    continue;
                }
                active += 1;
                started[i] = true;
                let sender = tx.clone();
                scope.spawn(move || {
                    let _ = sender.send((i, run(i, job)));
                });
            }
            if active == 0 {
                return Err(Error::other("Blocked Swift module plan"));
            }
            let (index, result) = rx.recv().map_err(Error::other)?;
            // On failure the scope joins already running compilers before
            // handing control back to cleanup. Never start their dependents.
            result?;
            finished[index] = true;
            active -= 1;
            remaining -= 1;
        }
        Ok(())
    })
}

fn execute() -> Result<()> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    if args.len() < 4 {
        return Err(Error::other(
            "Expected mode, build paths and Swift compiler",
        ));
    }
    let root = PathBuf::from(&args[1]);
    let compiler = &args[3..];
    match args[0].to_str() {
        Some("bridge") => bridge(&root, Path::new(&args[2]), compiler),
        Some("libraries") => {
            let key = args[2]
                .to_str()
                .ok_or_else(|| Error::other("Invalid bridge key"))?;
            let jobs = plan(&fs::read_to_string(root.join("Modules/plan"))?)?;
            let cores = thread::available_parallelism().map_or(1, usize::from);
            let limit = env::var("POCKET_SWIFT_JOBS")
                .ok()
                .and_then(|n| n.parse().ok())
                .unwrap_or((cores / 3).clamp(1, 4))
                .clamp(1, 8);
            schedule(&jobs, limit, |i, job| library(&root, key, compiler, i, job))
        }
        _ => Err(Error::other("Unsupported Swift build mode")),
    }
}

fn main() -> ExitCode {
    match execute() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Barrier, Mutex};

    #[test]
    fn ready_siblings_run_together_after_their_parent() {
        let jobs = plan("Base\nLeft Base\nRight Base\nApp Left Right").unwrap();
        let siblings = Barrier::new(2);
        let order = Mutex::new(Vec::new());
        schedule(&jobs, 2, |id, _| {
            if id == 1 || id == 2 {
                assert_eq!(order.lock().unwrap()[0], 0);
                siblings.wait();
            }
            order.lock().unwrap().push(id);
            Ok(())
        })
        .unwrap();
        let order = order.into_inner().unwrap();
        assert_eq!((order.len(), order[0], order[3]), (4, 0, 3));
    }

    #[test]
    fn failed_jobs_do_not_release_dependents() {
        let jobs = plan("Base\nChild Base").unwrap();
        let result = schedule(&jobs, 2, |i, _| {
            assert_eq!(i, 0);
            Err(Error::other("failure"))
        });
        assert!(result.is_err());
    }

    #[test]
    fn only_internal_forward_build_plans_are_accepted() {
        for invalid in [
            "",
            "\n",
            "../Bad",
            "Bad-x",
            "A\nA",
            "Cycle Cycle",
            "A B\nB A",
        ] {
            assert!(plan(invalid).is_err());
        }
        assert!(plan("_NumericsShims\nNumbers _NumericsShims").is_ok());
    }
}
