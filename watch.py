"""Read local agent status. Use sidebar names only, never send chat messages or full paths."""
import datetime as dt
from contextlib import closing
from urllib.parse import unquote, urlparse
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import sqlite3
import stat
import subprocess
import sys
import time

HOME = Path.home()
AG = HOME / '.gemini/antigravity'
CODEX = HOME / '.codex'
ZSTD = shutil.which('zstd') or '/opt/homebrew/bin/zstd'
STALE = 20 * 60 * 1000
ACTIVE = {'working', 'approval'}


def millis():
    return time.time_ns() // 1_000_000


def stamp(s):
    return int(dt.datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp() * 1000)


def anon(s):
    return hashlib.sha256(s.encode()).hexdigest()[:12]


def counter(x):
    return isinstance(x, int) and x >= 0


class Task:
    def __init__(self, agent, name):
        self.agent, self.id = agent, anon(name)
        self.at = self.started = self.sent = 0
        self.state = 'idle'
        self.usage = self.quota = self.total = self.last = None
        self.project = self.title = ''
        self.wait = set()
        self.turn = None
        self.child = False
        self.offset = 0

    def start(self, at, turn=None):
        self.started, self.turn, self.state = at, turn, 'working'
        self.wait.clear()
        self.usage = None

    def add(self, i, o, c):
        if not (counter(i) and counter(o) and (i or o)):
            return
        u = self.usage or {'input': 0, 'output': 0, 'cache': 0}
        self.usage = {'input': u['input']+i, 'output': u['output']+o}
        if 'cache' in u and counter(c) and c <= i:
            self.usage['cache'] = u['cache'] + c

    def codex(self, row):
        p = row.get('payload') or {}
        if row['type'] == 'session_meta':
            source = p.get('source')
            self.child = bool(p.get('parent_thread_id') or p.get('agent_role') or
                              isinstance(source, dict) and 'subagent' in source)
            return
        if self.child or row['type'] not in ('event_msg', 'response_item'):
            return
        self.at = stamp(row['timestamp'])
        k = p.get('type')
        if row['type'] == 'response_item':
            # Asynchronous questions let an agent continue, and are not necessarily blockers.
            if k == 'function_call' and p.get('name') == 'request_user_input' and self.state in ACTIVE:
                self.wait.add(p.get('call_id'))
                self.state = 'approval'
            elif k == 'function_call_output' and p.get('call_id') in self.wait:
                self.wait.discard(p.get('call_id'))
                if not self.wait and self.state == 'approval':
                    self.state = 'working'
            return
        if k == 'task_started':
            self.start(self.at, p.get('turn_id'))
        elif p.get('turn_id') and self.turn and self.turn != p['turn_id']:
            return
        elif k in ('task_complete', 'turn_aborted', 'error') and self.state in ACTIVE:
            self.state = {'task_complete': 'done', 'turn_aborted': 'idle', 'error': 'error'}[k]
        elif k == 'token_count':
            info = p.get('info') or {}
            totals = info.get('total_token_usage') or {}
            prev = self.total
            if totals:
                self.total = totals
            if self.state in ACTIVE:
                vals = info.get('last_token_usage') or {}
                keys = ('input_tokens', 'output_tokens', 'cached_input_tokens')
                if prev and all(counter(prev.get(x)) and counter(totals.get(x)) and
                                totals[x] >= prev[x] for x in keys):
                    vals = {x: totals[x]-prev[x] for x in keys}
                self.add(*(vals.get(x) for x in keys))
            windows = p.get('rate_limits') or {}
            for minutes, label in ((300, '5h 剩余'), (10080, '本周剩余')):
                w = next((x for x in (windows.get('primary'), windows.get('secondary'))
                          if x and x.get('window_minutes') == minutes and
                          isinstance(x.get('used_percent'), (int, float))), None)
                if w:
                    self.quota = {'pct': min(100, max(0, round(100-w['used_percent']))), 'label': label}
                    break

    def dsh(self, row):
        k = row['type']
        if k == 'session':
            self.project = folder(row.get('cwd'))
            self.child = bool(row.get('parentSession') or row.get('delegationDepth'))
            return
        if self.child or not counter(row.get('time')):
            return
        self.at = row['time']
        p = row.get('data') or {}
        if k == 'session/title':
            source = (p.get('source') or {}).get('kind')
            if source != 'fallback':
                self.title = clean(p.get('title'))
        elif k == 'turn/start':
            self.start(self.at, p.get('turn'))
        elif self.state in ACTIVE:
            if k == 'turn/end':
                why = (p.get('reason') or {}).get('kind')
                self.state = {'completed': 'done', 'error': 'error'}.get(why, 'idle')
            elif k in ('approval/asked', 'approval/decided'):
                if k == 'approval/asked':
                    self.wait.add(p['id'])
                else:
                    self.wait.discard(p['id'])
                self.state = 'approval' if self.wait else 'working'
            elif k == 'assistant/message':
                u = p.get('usage') or {}
                i, c = u.get('inputTokens'), u.get('cacheReadTokens', 0)
                if counter(i) and counter(c):
                    self.add(i+c, u.get('outputTokens'), c)

    def agy(self, row):
        at = stamp(row['created_at'])
        if at < self.started - 1000:
            return
        k, status = row['type'], row['status']
        if k == 'USER_INPUT':
            self.usage = None
            self.outcome = 'idle'
        elif k == 'ERROR_MESSAGE' or (k == 'PLANNER_RESPONSE' and status == 'ERROR'):
            self.outcome = 'error'
        elif k == 'PLANNER_RESPONSE' and status == 'DONE':
            self.outcome = 'done' if row.get('content') and not row.get('tool_calls') else 'idle'
            i, c = row.get('input_tokens'), row.get('cache_read_tokens', 0)
            if counter(i) and counter(c):
                self.add(i+c, row.get('output_tokens'), c)
        elif k == 'GENERIC':
            self.outcome = 'idle'

    def publish(self, now, boot):
        if self.child or not self.started:
            return
        if self.state in ACTIVE and now-self.at > STALE:
            self.state = 'idle'
        signature = (self.started, self.state, self.usage, self.quota, self.project, self.title)
        if self.last == signature and (self.state not in ACTIVE or now-self.sent < 10000):
            return
        if self.state not in ACTIVE and (self.last is None and (self.at < boot or self.state == 'idle')):
            return
        self.last, self.sent = signature, now
        msg = dict(agent=self.agent, id=self.id, state=self.state, started=self.started, at=self.at)
        if self.state != 'idle':
            msg.update(project=self.project or '未归档', title=self.title or '未命名 #'+self.id[-4:])
        if self.usage:
            msg['usage'] = self.usage
        if self.quota:
            msg['quota'] = self.quota
        print(json.dumps(msg, separators=(',', ':')), flush=True)


def feed(t, f, consume):
    while True:
        line = f.readline()
        if not line.endswith(b'\n'):
            break
        try:
            if t.agent != 'codex' or any(k in line[:150] for k in
                                         (b'"event_msg"', b'"session_meta"', b'"response_item"')):
                consume(json.loads(line))
        except (ValueError, KeyError, AttributeError, TypeError):
            pass
        t.offset += len(line)
        if t.child:
            return


def read_file(t, file):
    with file.open('rb') as f:
        f.seek(t.offset)
        if t.agent == 'dsh':
            # Each append is a new zstd frame. Retry unfinished frames next time.
            size = os.fstat(f.fileno()).st_size
            result = subprocess.run([ZSTD, '-dcq'], input=f.read(size-t.offset),
                                    stderr=subprocess.DEVNULL, stdout=subprocess.PIPE, timeout=8)
            if result.returncode:
                return
            feed(t, io.BytesIO(result.stdout), t.dsh)
            t.offset = size
        else:
            feed(t, f, t.codex if t.agent == 'codex' else t.agy)


def writer(name):
    """A live Desktop writer holds an exclusive lock, even while waiting on tools."""
    lock = CODEX / 'thread-writer-locks' / (name+'.lock')
    try:
        fd = os.open(lock, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        try:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid():
                return None
            try:
                fcntl.flock(fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
            except BlockingIOError:
                return True
            return False
        finally:
            os.close(fd)
    except OSError:
        return None


def clean(value):
    return ' '.join(str(value or '').split())[:120]


def folder(path):
    if not path or Path(path) == HOME or Path(path).is_relative_to(HOME/'Documents/Codex'):
        return '未归档'
    return clean(Path(path).name)


def codex_names(tasks, now):
    active = {p.stem[-36:]: t for p,t in tasks.items() if t.agent=='codex' and not t.child
              and (t.state in ACTIVE or (t.state in ('done','error') and now-t.at<35000))}
    if not active:
        return
    prefs = {}
    try:
        with closing(sqlite3.connect((CODEX/'.codex-global-state.sqlite').as_uri()+'?mode=ro', uri=True, timeout=.1)) as c:
            for k,v in c.execute("SELECT key,value FROM settings WHERE key in ('local-projects','thread-project-assignments','projectless-thread-ids')"):
                prefs[k] = json.loads(v)
    except (OSError,sqlite3.Error,ValueError):
        pass
    projects = prefs.get('local-projects') or {}
    assigned = prefs.get('thread-project-assignments') or {}
    unfiled = set(prefs.get('projectless-thread-ids') or [])
    with closing(sqlite3.connect((CODEX/'state_5.sqlite').as_uri()+'?mode=ro', uri=True, timeout=.1)) as c:
        names = dict(c.execute('SELECT id,name FROM projects'))
        names.update({k:v['name'] for k,v in projects.items() if v.get('name')})
        roots = list(c.execute('SELECT project_id,path FROM project_roots'))
        roots.extend((k,r) for k,v in projects.items() for r in v.get('rootPaths',[]))
        for tid,t in active.items():
            row = c.execute('SELECT name,cwd,project_id FROM threads WHERE id=?',(tid,)).fetchone()
            if not row:
                continue
            name,cwd,pid = row
            pid = (assigned.get(tid) or {}).get('projectId') or pid
            project = names.get(pid)
            if not project and tid in unfiled:
                project = '未归档'
            if not project and cwd:
                matches = [(len(r),names[k]) for k,r in roots if r and k in names and Path(cwd).is_relative_to(r)]
                deepest = max((n for n,_ in matches),default=0)
                choices = {v for n,v in matches if n==deepest}
                if len(choices)==1:
                    project = choices.pop()
            t.project = clean(project) or folder(cwd)
            t.title = clean(name)


def confirm_codex(tasks, now):
    """Only reconcile a matching root turn. Never let a delayed DB reset a newer turn."""
    file = CODEX / 'thread_history_1.sqlite'
    if not file.exists():
        return
    conn = sqlite3.connect(file.as_uri()+'?mode=ro', uri=True, timeout=0.10)
    try:
        for path, t in tasks.items():
            if t.agent != 'codex' or not t.turn or t.child or t.state not in ACTIVE:
                continue
            name = path.stem[-36:]
            row = conn.execute('''SELECT turn_id,status,completed_at FROM thread_turns
                WHERE thread_id=? AND root_turn_id=turn_id
                ORDER BY rollout_ordinal DESC LIMIT 1''', (name,)).fetchone()
            if not row or row[0] != t.turn:
                continue
            _, status, ended = row
            if status in ('completed', 'failed', 'interrupted') and ended:
                t.state = {'completed': 'done', 'failed': 'error', 'interrupted': 'idle'}[status]
                t.at = max(t.at, int(ended)*1000)
            elif status == 'inProgress' and not ended:
                held = writer(name)
                if held:
                    t.at = now
                elif held is False and now-t.at>15000:
                    t.state = 'idle'
    finally:
        conn.close()


def logs(tasks, agent, paths, now):
    for path in paths:
        try:
            n = path.stat().st_size
            if path not in tasks or tasks[path].offset > n:
                if now - path.stat().st_mtime*1000 > STALE:
                    continue
                tasks[path] = Task(agent, path.stem[-36:] if agent == 'codex' else path.parent.name)
            task = tasks[path]
            if not task.child and task.offset < n:
                read_file(task, path)
        except (OSError, subprocess.TimeoutExpired):
            continue


def antigravity(tasks, now):
    file = AG / 'conversation_summaries.db'
    if not file.exists():
        return
    uri = file.as_uri() + '?mode=ro'
    if not Path(str(file)+'-wal').exists():
        uri += '&immutable=1'
    conn = sqlite3.connect(uri, uri=True, timeout=0.15)
    try:
        rows = conn.execute('''SELECT conversation_id, status, killed, last_modified_time,
            last_user_input_time,title,workspace_uris FROM conversation_summaries WHERE nesting_depth=0
            AND COALESCE(parent_conversation_id,'')='' ''').fetchall()
    finally:
        conn.close()
    for name, status, killed, updated, entered, title, uris in rows:
        try:
            at, start = stamp(updated), stamp(entered)
            if not name or '/' in name or '..' in name or now-at>STALE or start<=0:
                continue
            t = tasks.setdefault(name, Task('antigravity', name))
            t.title = clean(title)
            try:
                roots = json.loads(uris or '[]')
                if roots and isinstance(roots[0],str):
                    t.project = folder(unquote(urlparse(roots[0]).path))
            except (ValueError,KeyError,TypeError):
                pass
            if start != t.started:
                t.start(start)
                t.offset, t.outcome = 0, 'idle'
            t.at = at
            path = AG/'brain'/name/'.system_generated/logs/transcript.jsonl'
            if path.exists() and path.stat().st_size > t.offset:
                read_file(t, path)
            mode = status.removeprefix('CASCADE_RUN_STATUS_')
            if killed or mode in ('CANCELLED', 'ABORTED'):
                t.state = 'idle'
            elif mode == 'IDLE':
                t.state = t.outcome
            elif mode in ('RUNNING', 'WORKING', 'IN_PROGRESS'):
                t.state = 'working'
            elif mode in ('WAITING_FOR_USER_INPUT', 'WAITING_FOR_APPROVAL'):
                t.state = 'approval'
            elif mode in ('ERROR', 'FAILED'):
                t.state = 'error'
        except (ValueError, OSError, TypeError):
            continue


def main():
    tasks, boot = {}, millis()
    while True:
        now = millis()
        # Resume of an old thread appends to its original date folder.
        logs(tasks, 'codex', (CODEX/'sessions').glob('*/*/*/rollout-*.jsonl'), now)
        try:
            confirm_codex(tasks, now)
        except (sqlite3.Error, OSError):
            pass
        logs(tasks, 'dsh', (HOME/'.dsh/sessions').glob('*/*/session.v4.jsonl.zstd'), now)
        try:
            antigravity(tasks, now)
        except (sqlite3.Error, OSError):
            pass
        try:
            codex_names(tasks, now)
        except (sqlite3.Error, OSError, TypeError, AttributeError, ValueError):
            pass
        for t in tasks.values():
            t.publish(now, boot)
        if '--once' in sys.argv:
            return
        time.sleep(2)


if __name__ == '__main__':
    main()
