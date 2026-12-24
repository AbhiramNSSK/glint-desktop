use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::thread;
use tiny_http::{Header, Response, Server};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReviewComment {
    pub id: String,
    pub author: String,
    pub page: usize,
    pub text: String,
    pub created_at: String,
    pub resolved: bool,
}

#[derive(Default)]
struct ShareState {
    running: bool,
    port: u16,
    doc_name: String,
    comments: Vec<ReviewComment>,
}

static STATE: once_cell_lite::Lazy<Arc<Mutex<ShareState>>> =
    once_cell_lite::Lazy::new(|| Arc::new(Mutex::new(ShareState::default())));

mod once_cell_lite {
    use std::sync::{Mutex, OnceLock};
    pub struct Lazy<T> {
        init: fn() -> T,
        cell: OnceLock<T>,
    }
    impl<T> Lazy<T> {
        pub const fn new(init: fn() -> T) -> Self {
            Self { init, cell: OnceLock::new() }
        }
    }
    impl<T> std::ops::Deref for Lazy<T> {
        type Target = T;
        fn deref(&self) -> &Self::Target {
            self.cell.get_or_init(self.init)
        }
    }
    #[allow(dead_code)]
    pub type Unused = Mutex<()>;
}

pub fn start_review_server(doc_name: String, port: u16) -> Result<String, String> {
    let mut st = STATE.lock().unwrap();
    if st.running {
        return Ok(format!("http://127.0.0.1:{}/", st.port));
    }
    let server = Server::http(format!("0.0.0.0:{port}"))
        .map_err(|e| format!("Failed to bind review server on port {port}: {e}"))?;
    st.running = true;
    st.port = port;
    st.doc_name = doc_name.clone();
    drop(st);

    let url = format!("http://127.0.0.1:{port}/");
    thread::spawn(move || {
        for mut req in server.incoming_requests() {
            let st_check = STATE.lock().unwrap();
            if !st_check.running {
                break;
            }
            let current_doc = st_check.doc_name.clone();
            let comments_snapshot = st_check.comments.clone();
            drop(st_check);

            let path = req.url().to_string();
            if path == "/api/comments" && req.method().as_str() == "GET" {
                let json = serde_json::to_string(&comments_snapshot).unwrap_or("[]".to_string());
                let h = Header::from_bytes("Content-Type", "application/json").unwrap();
                let _ = req.respond(Response::from_string(json).with_header(h));
            } else if path == "/api/comments" && req.method().as_str() == "POST" {
                let mut body = String::new();
                let _ = req.as_reader().read_to_string(&mut body);
                if let Ok(comment) = serde_json::from_str::<ReviewComment>(&body) {
                    STATE.lock().unwrap().comments.push(comment);
                }
                let h = Header::from_bytes("Content-Type", "application/json").unwrap();
                let _ = req.respond(Response::from_string(r#"{"ok":true}"#).with_header(h));
            } else {
                let page_html = format!(
                    r#"<!doctype html><html><head><meta charset="utf-8"><title>Glint Shared Review — {current_doc}</title>
<style>body{{font-family:system-ui,sans-serif;background:#faf8f3;color:#111625;max-width:760px;margin:32px auto;padding:16px}}
.card{{background:#fff;border:1px solid rgba(17,22,37,.12);border-radius:16px;padding:24px;box-shadow:0 12px 30px rgba(17,22,37,.08);margin-bottom:16px}}
input,textarea{{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid #cbd5e1;margin:6px 0 12px;font-family:inherit}}
button{{background:#111625;color:#fff;border:0;border-radius:999px;padding:10px 20px;font-weight:600;cursor:pointer}}
.c{{border-left:3px solid #2563eb;padding:8px 12px;background:#f8fafc;border-radius:8px;margin-bottom:10px}}</style></head>
<body><div class="card"><h1>Glint Shared Review</h1><p>Document: <b>{current_doc}</b></p>
<div id="list"></div><hr/><h3>Add Comment</h3>
<input id="author" placeholder="Your name" value="Reviewer"/>
<input id="page" type="number" min="1" value="1" placeholder="Page number"/>
<textarea id="text" rows="3" placeholder="Write your review note..."></textarea>
<button onclick="send()">Post Comment</button></div>
<script>
async function load(){{const r=await fetch('/api/comments');const d=await r.json();document.getElementById('list').innerHTML=d.map(c=>`<div class="c"><b>${{c.author}}</b> · Page ${{c.page}}<br/>${{c.text}}</div>`).join('')||'<p>No review comments yet.</p>';}}
async function send(){{const body={{id:crypto.randomUUID(),author:author.value||'Reviewer',page:Number(page.value)||1,text:text.value,created_at:new Date().toISOString(),resolved:false}};if(!body.text)return;await fetch('/api/comments',{{method:'POST',headers:{{'Content-Type':'application/json'}},body:JSON.stringify(body)}});text.value='';load();}}
load();setInterval(load,2500);
</script></body></html>"#
                );
                let h = Header::from_bytes("Content-Type", "text/html; charset=utf-8").unwrap();
                let _ = req.respond(Response::from_string(page_html).with_header(h));
            }
        }
    });
    Ok(url)
}

pub fn stop_review_server() {
    let mut st = STATE.lock().unwrap();
    st.running = false;
}

pub fn get_review_comments() -> Vec<ReviewComment> {
    STATE.lock().unwrap().comments.clone()
}
