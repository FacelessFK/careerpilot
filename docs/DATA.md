# Your data: location, backup, export, restore and delete

## Where it lives

One data directory holds exactly one candidate profile.

| OS | Default |
|---|---|
| Windows | `%APPDATA%\CareerPilot` |
| macOS | `~/Library/Application Support/CareerPilot` |
| Linux | `$XDG_DATA_HOME/careerpilot`, else `~/.local/share/careerpilot` |

Set `CAREERPILOT_HOME` to an absolute path to use another directory (for example a separate test profile). CareerPilot refuses a data directory inside its own source checkout, and `careerpilot doctor` warns when the directory is inside any Git working tree, so personal data is not committed by accident.

```text
<data dir>/
  careerpilot.db     SQLite database (plus -wal/-shm files while in use)
  documents/         exported resumes and cover letters (v0.3), mode 600 files
  backups/           backups and automatic pre-restore safety copies
  exports/           default location for export bundles
  logs/              reserved for run logs (from v0.4)
```

On macOS and Linux the directory is created with mode 700 and the database with mode 600. On Windows the default location is inside your user profile, which is private to your account by default.

CareerPilot does not encrypt the database. Use OS disk encryption: BitLocker (Windows), FileVault (macOS) or LUKS (Linux).

## What the database holds from v0.2

- **Scans** (`project_scans`): for each scan, the consent (method, time, preview hash), the limits, counts, and the report: paths of included and excluded files with reasons, and the analysis summary. File contents are not stored, except the short excerpts below.
- **Evidence** (`evidence_items`): each proposed, approved or rejected item with its source (project, file path, line), an excerpt of at most 300 characters, basis, confidence and the hash of what you approved.
- **Audit trail** (`evidence_events`): every proposal, edit, approval, rejection, reopen and profile apply. It is append-only: the database refuses changes or deletions there.
- **Resume imports** (`resume_imports`): the file name, size, SHA-256 hash and the extracted text (so every proposal can point to its line). The original file is not copied.

Secrets are never stored: files that look like credentials are skipped before reading, and files whose contents look like a secret are skipped without storing any part of them. Git remote URLs are stored without user names, passwords or tokens.

All of this is personal data and is included in exports. Unregistering a project keeps its scans and evidence; `careerpilot delete` removes everything.

## What the database holds from v0.3

- **Job postings** (`job_postings`): jobs you added: the source (pasted text, file, URL or AI host), the URL and when it was fetched, title, company, language, the cleaned text, its hash (the same text is stored once) and the requirement analysis. Archived jobs are kept.
- **Documents** (`workspace_documents`): one per kind (resume or cover letter), purpose (master or tailored), language and job.
- **Versions** (`document_versions`): every version's full content (each sentence with the facts it cites), its content hash, a snapshot of the cited facts' hashes (so later profile changes are noticed), the change summary, the checks at creation, its status and the approved hash. The database refuses changes to a stored version's content, and refuses `approved` without a matching approved hash.
- **Version history** (`document_events`): created, approved, rejected, reopened and exported, with who did it (`user_cli` or `host`; only `created` may be done by a host) and, for exports, the format and file path. Append-only: the database refuses changes or deletions.

Exported files in `documents/` are yours to move or delete; CareerPilot never sends them anywhere. They are included in `careerpilot export` bundles. Exports written elsewhere with `--output` are not tracked beyond the path in the history, and CareerPilot warns when you write one inside a Git working tree.

## Backup

```sh
careerpilot backup          # writes backups/careerpilot-<timestamp>-manual.db
careerpilot backup --list
```

Backups are consistent online copies made with SQLite's backup API, safe to take while Claude Code is connected.

## Export

```sh
careerpilot export                       # <data dir>/exports/careerpilot-export-<timestamp>.zip
careerpilot export --output ~/careerpilot.zip
```

An export is a zip containing:
- `manifest.json`: format name and version, CareerPilot version, schema version, creation time, row counts per table, a SHA-256 checksum of `data.json` and of every document;
- `data.json`: every row of every table, readable without CareerPilot;
- `documents/`: your documents folder.

Exports contain personal data, including work eligibility. Store them as carefully as the data directory. CareerPilot warns if you write one inside a Git repository.

## Restore

```sh
careerpilot restore ~/careerpilot.zip
careerpilot restore "<data dir>/backups/careerpilot-20261204T150000Z-manual.db"
```

Restore:
1. shows what the file contains and asks you to type `replace my careerpilot data` (or pass `--confirm "replace my careerpilot data"` in scripts);
2. builds the restored database in a staging folder and verifies it (checksums, integrity check, foreign keys);
3. copies your current database to `backups/careerpilot-<timestamp>-pre-restore.db` (and, for exports, moves your current documents to `backups/documents-<timestamp>-pre-restore`);
4. swaps the restored data in.

If anything fails before step 4, your current data is untouched. Exports from older CareerPilot versions are imported at their own schema version and then migrated forward. Files from a newer CareerPilot are refused with a message to update first. Archives with unexpected tables or columns, bad checksums or unsafe file paths are refused.

Close other CareerPilot commands before restoring. Claude Code can stay connected; the MCP server opens the database per request.

## Delete

```sh
careerpilot delete                 # everything, including backups
careerpilot delete --keep-backups
```

Delete lists every file and folder it will remove with sizes, then asks you to type `delete my careerpilot data` (or pass `--confirm "delete my careerpilot data"`). It only touches the CareerPilot data directory. Registered project folders are never modified or deleted. Export first if you might want the data back.

## Updates

`git pull`, `npm install`, `npm run setup`. Migrations are applied automatically when CareerPilot opens the database; each one runs in a transaction and is recorded with a checksum. Editing an applied migration file is detected and refused. A database written by a newer CareerPilot is refused rather than modified.
