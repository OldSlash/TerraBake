//! Embedded desktop panel. A private Wry protocol routes requests directly into Rust.
use anyhow::{Context, Result, bail, ensure};
use std::{
    env,
    path::Path,
    sync::{atomic::AtomicBool, mpsc},
    time::{Duration, Instant},
};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::run_return::EventLoopExtRunReturn,
    window::WindowBuilder,
};
use terrabake_native::DesktopPanel;
use wry::{
    RequestAsyncResponder, WebContext, WebViewBuilder, WebViewBuilderExtWindows,
    http::{Request, Response},
};

const ORIGIN: &str = "https://terrabake.localhost";
const HOME: &str = "terrabake://localhost/viewer/index.html?bake=1";

/// The arguments wry gives the browser when none are set (0.58), and the faster of two graphics
/// cards: the browser would take the one that saves power, on which a large map is slow.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
     --autoplay-policy=no-user-gesture-required --force_high_performance_gpu";

fn dispatch(panel: &DesktopPanel, request: Request<Vec<u8>>, reply: RequestAsyncResponder) {
    let method = request.method().as_str();
    let path = request
        .uri()
        .path_and_query()
        .map(|p| p.as_str())
        .unwrap_or("/");
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|s| s.to_str().ok())
            .unwrap_or("")
    };
    let (status, mime, bytes, part) = if !matches!(method, "GET" | "HEAD")
        && (header("origin") != ORIGIN || !header("content-type").starts_with("application/json"))
    {
        (
            403,
            "application/json",
            br#"{"code":"forbidden","values":{},"paths":[]}"#.to_vec(),
            None,
        )
    } else {
        // a part of a file: `bytes=<first>-<last>`
        let range = header("range")
            .strip_prefix("bytes=")
            .and_then(|r| r.split_once('-'))
            .and_then(|(from, to)| Some((from.parse().ok()?, to.parse().ok()?)));
        panel.request_part(method, path, request.body(), range)
    };
    let mut answer = Response::builder();
    if let Some(part) = part {
        answer = answer.header("Content-Range", part);
    }
    reply.respond(
        answer
            .status(status)
            .header("Content-Type", mime)
            .header("Cache-Control", "no-store")
            .header("X-Content-Type-Options", "nosniff")
            .body(bytes)
            .expect("known response headers"),
    );
}

fn open(probe: bool) -> Result<()> {
    let panel = DesktopPanel::open().context(
        "Cannot open the local map library. Close any other copy and check write access.",
    )?;
    let mut events = EventLoopBuilder::<String>::with_user_event().build();
    let window = WindowBuilder::new()
        .with_title("TerraBake")
        .with_visible(!probe)
        .with_inner_size(LogicalSize::new(1320.0, 860.0))
        .with_min_inner_size(LogicalSize::new(800.0, 540.0))
        .build(&events)?;
    let mut context = WebContext::new(Some(std::env::current_dir()?.join("data/webview")));
    let (send, recv) = mpsc::channel::<Option<(Request<Vec<u8>>, RequestAsyncResponder)>>();
    let shutdown = send.clone();
    let worker = std::thread::Builder::new()
        .name("map-resources".into())
        .spawn(move || {
            while let Ok(Some((req, reply))) = recv.recv() {
                dispatch(&panel, req, reply);
            }
        })?;
    let proxy = events.create_proxy();
    let mut builder = WebViewBuilder::new_with_web_context(&mut context)
        .with_focused(!probe)
        .with_https_scheme(true)
        .with_additional_browser_args(BROWSER_ARGS)
        .with_asynchronous_custom_protocol("terrabake".into(), move |_, req, reply| {
            let _ = send.send(Some((req, reply)));
        })
        .with_navigation_handler(|url| {
            url.starts_with("https://terrabake.localhost/viewer/")
                || url.starts_with("terrabake://localhost/viewer/")
        })
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .with_ipc_handler(move |req| {
            let _ = proxy.send_event(req.into_body());
        })
        .with_initialization_script(include_str!("ready.js"));
    if probe {
        builder = builder.with_initialization_script(include_str!("probe.js"));
    }
    let view = builder.with_url(HOME).build(&window).context(
        "Cannot create the map window. Check that Microsoft WebView2 Runtime is installed.",
    )?;
    let until = Instant::now() + Duration::from_secs(60);
    let mut ready = false;
    let mut result = Ok(());
    let mut tested = false;
    events.run_return(|event, _, flow| {
        *flow = if ready && !probe {
            ControlFlow::Wait
        } else {
            ControlFlow::WaitUntil(until)
        };
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *flow = ControlFlow::Exit,
            Event::UserEvent(s) if s == "ready" => ready = true,
            Event::UserEvent(s) if s.starts_with("error:") && (!ready || probe) => {
                result = Err(anyhow::anyhow!(s));
                *flow = ControlFlow::Exit;
            }
            Event::UserEvent(s) if probe && s.starts_with("tested:") => {
                tested = true;
                println!("{s}");
                *flow = ControlFlow::Exit;
            }
            _ if (!ready || probe) && Instant::now() > until => {
                result = Err(anyhow::anyhow!(
                    "TerraBake could not load the map in time. Check the runtime files and write access."
                ));
                *flow = ControlFlow::Exit;
            }
            _ => {}
        }
    });
    let _ = shutdown.send(None);
    drop(view);
    worker
        .join()
        .map_err(|_| anyhow::anyhow!("Map worker failed"))?;
    if probe {
        result?;
        ensure!(
            ready && tested,
            "Webview exited before completing its checks"
        );
        return Ok(());
    }
    result
}

fn start() -> Result<()> {
    ensure!(
        Path::new("viewer/index.html").is_file(),
        "Missing viewer. Extract the complete application."
    );
    match env::args_os().nth(1).as_deref().and_then(|s| s.to_str()) {
        None if env::args_os().len() == 1 => open(false),
        Some("--self-test") => open(true),
        Some("serve") => {
            let args = terrabake_native::Args::read(env::args_os())?;
            terrabake_native::run(&args, &AtomicBool::new(false))?;
            Ok(())
        }
        _ => bail!("Usage: TerraBake.exe [--self-test | serve --port PORT]"),
    }
}

/// # Safety
/// The launcher supplies a writable, zero-initialized UTF-16 buffer of length capacity.
#[unsafe(no_mangle)]
pub unsafe extern "system" fn terrabake_main(message: *mut u16, capacity: usize) -> i32 {
    let result = std::panic::catch_unwind(start)
        .unwrap_or_else(|_| Err(anyhow::anyhow!("TerraBake failed to initialize")));
    if let Err(e) = result {
        // SAFETY: the launcher keeps this buffer alive for the entire call.
        let dest = unsafe { std::slice::from_raw_parts_mut(message, capacity) };
        for (to, from) in dest
            .iter_mut()
            .take(capacity.saturating_sub(1))
            .zip(format!("{e:#}").encode_utf16())
        {
            *to = from;
        }
        return 1;
    }
    0
}
