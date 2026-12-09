use std::{
    fs::File,
    io::{self, Read, Seek, SeekFrom, Write},
    net::{Shutdown, TcpListener, TcpStream},
    path::PathBuf,
    sync::{Arc, Mutex},
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

#[cfg(target_os = "windows")]
const LAUNCHER_ORIGIN: &str = "http://tauri.localhost";
#[cfg(not(target_os = "windows"))]
const LAUNCHER_ORIGIN: &str = "tauri://localhost";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(2);
const MAX_REQUEST_BYTES: usize = 8192;

pub(super) struct Source {
    url: String,
    lifecycle: Arc<Mutex<Lifecycle>>,
    worker: Option<JoinHandle<()>>,
}

#[derive(Default)]
struct Lifecycle {
    stopped: bool,
    active: Option<TcpStream>,
}

impl Source {
    pub(super) fn start(path: PathBuf, mime: &'static str, id: &str) -> Result<Self, String> {
        if !super::local_id(id) {
            return Err("皮肤导入标识无效。".into());
        }
        let file = File::open(path).map_err(|error| error.to_string())?;
        let metadata = file.metadata().map_err(|error| error.to_string())?;
        if !metadata.is_file() || metadata.len() == 0 {
            return Err("皮肤导入文件无效。".into());
        }

        let listener = crate::loopback_listener()?;
        listener
            .set_nonblocking(true)
            .map_err(|error| error.to_string())?;
        let host = listener
            .local_addr()
            .map_err(|error| error.to_string())?
            .to_string();
        let target = format!("/{id}");
        let url = format!("http://{host}{target}");
        let staged_file = StagedFile {
            file,
            length: metadata.len(),
            mime,
            host,
            target,
        };
        let lifecycle = Arc::new(Mutex::new(Lifecycle::default()));
        let worker_lifecycle = Arc::clone(&lifecycle);
        let worker = thread::Builder::new()
            .name("dream-skin-source".into())
            .spawn(move || serve(listener, staged_file, worker_lifecycle))
            .map_err(|error| error.to_string())?;
        Ok(Self {
            url,
            lifecycle,
            worker: Some(worker),
        })
    }

    pub(super) fn url(&self) -> &str {
        &self.url
    }
}

impl Drop for Source {
    fn drop(&mut self) {
        {
            let mut lifecycle = self.lifecycle.lock().unwrap();
            lifecycle.stopped = true;
            if let Some(active) = lifecycle.active.take() {
                let _ = active.shutdown(Shutdown::Both);
            }
        }
        if let Some(worker) = self.worker.take() {
            worker.thread().unpark();
            // Wait for the reader to release the staged file before moving its directory.
            let _ = worker.join();
        }
    }
}

fn serve(listener: TcpListener, mut file: StagedFile, lifecycle: Arc<Mutex<Lifecycle>>) {
    while !lifecycle.lock().unwrap().stopped {
        let mut stream = match listener.accept() {
            Ok((stream, _)) => stream,
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                thread::park_timeout(Duration::from_millis(25));
                continue;
            }
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(_) => break,
        };
        let Ok(active) = stream.try_clone() else {
            continue;
        };
        {
            let mut lifecycle = lifecycle.lock().unwrap();
            if lifecycle.stopped {
                break;
            }
            lifecycle.active = Some(active);
        }
        let _ = stream
            .set_nonblocking(false)
            .and_then(|()| stream.set_write_timeout(Some(REQUEST_TIMEOUT)))
            .and_then(|()| file.respond(&mut stream));
        lifecycle.lock().unwrap().active = None;
    }
}

struct StagedFile {
    file: File,
    length: u64,
    mime: &'static str,
    host: String,
    target: String,
}

impl StagedFile {
    fn respond(&mut self, stream: &mut TcpStream) -> io::Result<()> {
        let mut buffer = [0; MAX_REQUEST_BYTES];
        let Some(request) = request_headers(stream, &mut buffer)? else {
            return Ok(());
        };
        let mut lines = request.split("\r\n");
        let mut request_line = lines.next().unwrap_or_default().split(' ');
        let (Some("GET"), Some(target), Some("HTTP/1.1" | "HTTP/1.0"), None) = (
            request_line.next(),
            request_line.next(),
            request_line.next(),
            request_line.next(),
        ) else {
            return reject(stream, "400 Bad Request");
        };
        let (mut host, mut origin, mut range) = (None, None, None);
        for line in lines {
            let Some((name, value)) = line.split_once(':') else {
                return reject(stream, "400 Bad Request");
            };
            let slot = if name.eq_ignore_ascii_case("host") {
                &mut host
            } else if name.eq_ignore_ascii_case("origin") {
                &mut origin
            } else if name.eq_ignore_ascii_case("range") {
                &mut range
            } else {
                continue;
            };
            if slot.replace(value.trim_matches([' ', '\t'])).is_some() {
                return reject(stream, "400 Bad Request");
            }
        }
        if target != self.target
            || host != Some(self.host.as_str())
            || origin != Some(LAUNCHER_ORIGIN)
        {
            return reject(stream, "404 Not Found");
        }

        let (start, end, status) = match range {
            Some(range) => {
                let Some((start, end)) = range_bounds(range, self.length) else {
                    return write!(
                        stream,
                        "HTTP/1.1 416 Range Not Satisfiable\r\n\
                         Access-Control-Allow-Origin: {LAUNCHER_ORIGIN}\r\n\
                         Content-Range: bytes */{}\r\n\
                         Content-Length: 0\r\nConnection: close\r\n\r\n",
                        self.length
                    );
                };
                (start, end, "206 Partial Content")
            }
            None => (0, self.length - 1, "200 OK"),
        };
        let byte_count = end - start + 1;
        write!(
            stream,
            "HTTP/1.1 {status}\r\n\
             Access-Control-Allow-Origin: {LAUNCHER_ORIGIN}\r\n\
             Cache-Control: no-store\r\n\
             X-Content-Type-Options: nosniff\r\n\
             Accept-Ranges: bytes\r\n\
             Content-Type: {}\r\n\
             Content-Length: {byte_count}\r\nConnection: close\r\n",
            self.mime
        )?;
        if range.is_some() {
            write!(
                stream,
                "Content-Range: bytes {start}-{end}/{}\r\n",
                self.length
            )?;
        }
        stream.write_all(b"\r\n")?;

        self.file.seek(SeekFrom::Start(start))?;
        io::copy(&mut (&mut self.file).take(byte_count), stream)?;
        Ok(())
    }
}

fn reject(stream: &mut TcpStream, status: &str) -> io::Result<()> {
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    )
}

fn request_headers<'a>(stream: &mut TcpStream, bytes: &'a mut [u8]) -> io::Result<Option<&'a str>> {
    let deadline = Instant::now() + REQUEST_TIMEOUT;
    let mut used: usize = 0;
    while used < bytes.len() {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            break;
        }
        stream.set_read_timeout(Some(remaining))?;
        let count = stream.read(&mut bytes[used..])?;
        if count == 0 {
            break;
        }
        let start = used.saturating_sub(3);
        used += count;
        if let Some(end) = bytes[start..used]
            .windows(4)
            .position(|end| end == b"\r\n\r\n")
        {
            return Ok(std::str::from_utf8(&bytes[..start + end]).ok());
        }
    }
    Ok(None)
}

fn range_bounds(header: &str, length: u64) -> Option<(u64, u64)> {
    let (first, last) = header.strip_prefix("bytes=")?.split_once('-')?;
    if !first
        .bytes()
        .chain(last.bytes())
        .all(|byte| byte.is_ascii_digit())
    {
        return None;
    }
    if first.is_empty() {
        let suffix = last.parse::<u64>().ok()?.min(length);
        return (suffix > 0).then_some((length - suffix, length - 1));
    }
    let start = first.parse::<u64>().ok()?;
    let end = if last.is_empty() {
        length - 1
    } else {
        last.parse::<u64>().ok()?.min(length - 1)
    };
    (start <= end).then_some((start, end))
}
