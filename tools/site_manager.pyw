"""A small window for editing sites.json, Tsuzuki's list of free manga sites.

Saving writes the file and commits only that file to Git. Tsuzuki reads the
new list the next time its page gets focus.
"""
import json
import os
import queue
import re
import subprocess
import threading
import tkinter as tk
import urllib.error
import urllib.request
from tkinter import messagebox, ttk
from urllib.parse import urlsplit

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE = os.path.join(ROOT, "sites.json")
LANGS = ["English", "Japanese"]
KINDS = {"Everything is free": "all", "Some of it is free": "some", "Free with a library card": "library"}
KEYS = ["name", "url", "lang", "kind", "id", "by", "here", "note", "search"]


# ---------- the list ----------
def load():
    with open(FILE, encoding="utf-8") as f:
        return json.load(f)


def save(sites):
    lines = ["  " + json.dumps({k: s[k] for k in KEYS if s.get(k) not in (None, "")}, ensure_ascii=False) for s in sites]
    text = "[\n" + ",\n".join(lines) + "\n]\n"
    json.loads(text)
    # Write beside it and swap, so a crash can't leave half a file.
    with open(FILE + ".tmp", "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    os.replace(FILE + ".tmp", FILE)


def host(url):
    return (urlsplit(url).hostname or "").removeprefix("www.")


def search_template(example):
    """Turn the address of a search for naruto into a reusable one."""
    example = example.strip()
    if not example or "{title}" in example:
        return example
    if not re.search("naruto", example, re.I):
        raise ValueError("Search the site for naruto, then paste that page's address. If the address doesn't contain the word, leave this box empty.")
    return re.sub("naruto", "{title}", example, count=1, flags=re.I)


def check(entry, others):
    """Raise ValueError with a message the user can act on."""
    if not entry["name"]:
        raise ValueError("Enter the site's name.")
    for key, label in (("url", "website address"), ("search", "search address")):
        value = entry.get(key)
        if not value and key == "search":
            continue
        try:
            parts = urlsplit(value)
            good = parts.scheme == "https" and "." in (parts.hostname or "") and not re.search(r"\s", value)
        except ValueError:
            good = False
        if not good:
            raise ValueError(f"The {label} must be a full address starting with https://")
    if entry.get("search") and host(entry["search"]).split(".")[-2:] != host(entry["url"]).split(".")[-2:]:
        raise ValueError("The search address belongs to a different website.")
    if not entry["by"]:
        raise ValueError("Enter the company or person who runs the site.")
    if not entry["note"]:
        raise ValueError("Write a short note about what is free.")
    for s in others:
        if s["name"].lower() == entry["name"].lower():
            raise ValueError(f"{s['name']} is already in the list.")
        if s["url"].rstrip("/") == entry["url"].rstrip("/"):
            raise ValueError(f"That address is already listed as {s['name']}.")


def place(sites, entry):
    """Keep sites of one language together."""
    last = max((i for i, s in enumerate(sites) if s["lang"] == entry["lang"]), default=len(sites) - 1)
    return sites[: last + 1] + [entry] + sites[last + 1:]


# ---------- outside world ----------
def git(*args):
    r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=90,
                       env={**os.environ, "GIT_TERMINAL_PROMPT": "0"}, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if r.returncode:
        raise RuntimeError((r.stderr or r.stdout).strip() or "Git failed.")
    return r.stdout.strip()


def commit(message):
    """Commit sites.json and nothing else, whatever else is changed."""
    git("add", "--", "sites.json")
    if not git("status", "--porcelain", "--", "sites.json"):
        return None
    git("commit", "-m", message, "--", "sites.json")
    return git("rev-parse", "--short", "HEAD")


def reachable(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=10):
            return True
    except urllib.error.HTTPError as e:
        return e.code not in (404, 410)  # many real sites refuse scripts
    except Exception:
        return False


def anilist_sites():
    body = json.dumps({"query": "{ExternalLinkSourceCollection(type:STREAMING,mediaType:MANGA){id site language}}"}).encode()
    req = urllib.request.Request("https://graphql.anilist.co", body, {"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.load(r)["data"]["ExternalLinkSourceCollection"]


def find_on_anilist(name, lang, rows):
    plain = lambda s: re.sub(r"[^a-z0-9+]", "", s.lower())
    return next((r for r in rows if plain(r["site"]) == plain(name) and r["language"] in (lang, None)), None)


# ---------- the window ----------
class Window:
    def __init__(self, root):
        self.root = root
        self.results = queue.Queue()
        self.editing = None
        root.title("Tsuzuki: manga sites")
        root.minsize(820, 560)
        style = ttk.Style()
        style.configure(".", font=("Segoe UI", 10))
        style.configure("Title.TLabel", font=("Segoe UI Semibold", 15))
        style.configure("Hint.TLabel", foreground="#5a6070", font=("Segoe UI", 9))

        side = ttk.Frame(root, padding=(14, 14, 0, 14))
        side.pack(side="left", fill="y")
        ttk.Label(side, text="Sites in Tsuzuki").pack(anchor="w", pady=(0, 6))
        frame = ttk.Frame(side)
        frame.pack(fill="y", expand=True)
        self.list = tk.Listbox(frame, width=26, activestyle="none", exportselection=False, font=("Segoe UI", 10), relief="flat", highlightthickness=1)
        bar = ttk.Scrollbar(frame, command=self.list.yview)
        self.list.config(yscrollcommand=bar.set)
        self.list.pack(side="left", fill="y", expand=True)
        bar.pack(side="left", fill="y")
        self.list.bind("<<ListboxSelect>>", self.pick)
        ttk.Button(side, text="New site", command=self.clear).pack(fill="x", pady=(8, 0))

        form = ttk.Frame(root, padding=18)
        form.pack(side="left", fill="both", expand=True)
        form.columnconfigure(1, weight=1)
        self.title = ttk.Label(form, style="Title.TLabel")
        self.title.grid(columnspan=2, sticky="w", pady=(0, 12))
        self.v = {k: tk.StringVar() for k in ("name", "url", "lang", "kind", "by", "note", "search")}
        self.row = 1
        self.first = self.field(form, "Site name", "name")
        self.field(form, "Website address", "url", "The home page, or its page of free manga. Starts with https://")
        self.field(form, "Language", "lang", choices=LANGS)
        self.field(form, "What is free?", "kind", choices=list(KINDS))
        self.field(form, "Run by", "by", "The company, publisher or creator behind it")
        self.field(form, "Note", "note", "One line on what you can read free")
        self.field(form, "Search address", "search", "Optional. Search the site for naruto, then paste that page's address here")

        self.legit = tk.BooleanVar()
        self.push = tk.BooleanVar()
        self.legit_box = ttk.Checkbutton(form, variable=self.legit, text="I checked that this site is official or licensed (it names its publishers or creators)")
        self.legit_box.grid(row=self.row, columnspan=2, sticky="w", pady=(10, 2))
        ttk.Checkbutton(form, variable=self.push, text="Also push to GitHub").grid(row=self.row + 1, columnspan=2, sticky="w")
        buttons = ttk.Frame(form)
        buttons.grid(row=self.row + 2, columnspan=2, sticky="w", pady=(14, 8))
        self.save_btn = ttk.Button(buttons, command=self.submit)
        self.save_btn.pack(side="left", ipadx=10)
        self.remove_btn = ttk.Button(buttons, text="Remove site", command=self.remove)
        self.status = ttk.Label(form, wraplength=520, justify="left")
        self.status.grid(row=self.row + 3, columnspan=2, sticky="w")
        root.bind("<Return>", lambda e: None if isinstance(e.widget, (ttk.Button, tk.Listbox)) else self.submit())
        self.refresh()
        self.clear()
        root.after(100, self.poll)

    def field(self, form, label, key, hint=None, choices=None):
        ttk.Label(form, text=label).grid(row=self.row, column=0, sticky="w", padx=(0, 14), pady=(6, 0))
        var = self.v[key]
        w = ttk.Combobox(form, textvariable=var, values=choices, state="readonly") if choices else ttk.Entry(form, textvariable=var)
        w.grid(row=self.row, column=1, sticky="ew", pady=(6, 0))
        if hint:
            ttk.Label(form, text=hint, style="Hint.TLabel").grid(row=self.row + 1, column=1, sticky="w")
        self.row += 2
        return w

    def say(self, text, bad=False):
        self.status.config(text=text, foreground="#b3261e" if bad else "#1b6b3a")

    def refresh(self):
        self.sites = load()
        self.list.delete(0, "end")
        for s in self.sites:
            self.list.insert("end", s["name"])

    def clear(self):
        self.editing = None
        self.list.selection_clear(0, "end")
        for var in self.v.values():
            var.set("")
        self.v["lang"].set(LANGS[0])
        self.v["kind"].set(list(KINDS)[1])
        self.legit.set(False)
        self.title.config(text="Add a manga site")
        self.save_btn.config(text="Add and commit")
        self.remove_btn.pack_forget()
        self.say("")
        self.first.focus_set()

    def pick(self, _=None):
        if not self.list.curselection():
            return
        s = self.sites[self.list.curselection()[0]]
        self.editing = s["name"]
        for k, var in self.v.items():
            var.set(s.get(k, ""))
        self.v["kind"].set(next(t for t, v in KINDS.items() if v == s["kind"]))
        self.legit.set(False)
        self.title.config(text=f"Edit {s['name']}")
        self.save_btn.config(text="Save and commit")
        self.remove_btn.pack(side="left", padx=8)
        self.say("")

    def submit(self):
        if str(self.save_btn["state"]) == "disabled":
            return
        entry = {k: " ".join(var.get().split()) for k, var in self.v.items()}
        entry["kind"] = KINDS[entry["kind"]]
        try:
            entry["search"] = search_template(entry["search"])
            sites = load()  # fresh, in case the file was edited by hand
            check(entry, [s for s in sites if s["name"] != self.editing])
            if not self.legit.get():
                raise ValueError("Tick the box to confirm that the site is official or licensed.")
        except (ValueError, OSError) as e:
            return self.say(str(e), bad=True)
        self.work("Checking the site…", self.store, entry, self.editing, self.push.get())

    def store(self, entry, editing, push):
        notes = []
        if not reachable(entry["url"]):
            raise RuntimeError(f"{entry['url']} did not open. Check the address and your connection. Nothing was saved.")
        old = next((s for s in load() if s["name"] == editing), {})
        entry = {**{k: old[k] for k in ("here",) if k in old}, **entry}
        same = old.get("name") == entry["name"] and old.get("lang") == entry["lang"]
        if same and old.get("id"):
            entry["id"] = old["id"]
        else:
            try:
                match = find_on_anilist(entry["name"], entry["lang"], anilist_sites())
                if match:
                    entry["id"] = match["id"]
                    if entry["lang"] == "English":
                        entry["name"] = match["site"]  # links are matched by this spelling
                else:
                    notes.append("AniList doesn't list this site, so its card has no Browse titles button.")
            except Exception:
                notes.append("AniList could not be reached, so its card has no Browse titles button. Save it again later to add one.")
        sites = load()
        check(entry, [s for s in sites if s["name"] != editing])
        if old and old["lang"] == entry["lang"]:
            sites = [entry if s["name"] == editing else s for s in sites]
        else:
            sites = place([s for s in sites if s["name"] != editing], entry)
        save(sites)
        verb = "Update" if editing else "Add"
        return entry["name"], "\n".join([self.record(f"{verb} {entry['name']} in manga sites" if editing else f"Add {entry['name']} to manga sites", push), *notes])

    def record(self, message, push):
        """Commit, and push if asked. The file is already saved by now."""
        try:
            done = commit(message)
        except Exception as e:
            raise RuntimeError(f"Saved to sites.json, but Git could not commit it:\n{e}")
        text = f"Saved and committed ({done})." if done else "Nothing had changed."
        if push:
            try:
                git("push")
                text += " Pushed to GitHub."
            except Exception as e:
                raise RuntimeError(f"{text} The push to GitHub failed:\n{e}")
        return text + " Switch to Tsuzuki to see it."

    def remove(self):
        name = self.editing
        if name and messagebox.askyesno("Remove site", f"Remove {name} from Tsuzuki?", parent=self.root):
            self.work("Removing…", self.drop, name, self.push.get())

    def drop(self, name, push):
        save([s for s in load() if s["name"] != name])
        return None, self.record(f"Remove {name} from manga sites", push)

    # Slow work runs on a thread; only the main thread touches the window.
    def work(self, text, job, *args):
        self.say(text)
        self.save_btn.state(["disabled"])
        self.remove_btn.state(["disabled"])
        self.list.config(state="disabled")

        def run():
            try:
                self.results.put((True, job(*args)))
            except Exception as e:
                self.results.put((False, str(e)))
        threading.Thread(target=run, daemon=True).start()

    def poll(self):
        try:
            good, value = self.results.get_nowait()
        except queue.Empty:
            pass
        else:
            self.save_btn.state(["!disabled"])
            self.remove_btn.state(["!disabled"])
            self.list.config(state="normal")
            self.refresh()
            if good:
                name, text = value
                self.clear()
                if name:
                    self.list.see([s["name"] for s in self.sites].index(name))
                self.say(text)
            else:
                self.say(value, bad=True)
        self.root.after(100, self.poll)


if __name__ == "__main__":
    try:
        from ctypes import windll
        windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        pass
    root = tk.Tk()
    try:
        Window(root)
    except (OSError, ValueError, KeyError) as e:
        messagebox.showerror("Tsuzuki", f"sites.json could not be read:\n{e}")
    else:
        root.mainloop()
