# QuizBuilder

Self-hosted online assessment platform. Run your own quiz and test server — spelling bees, multiple-choice exams, reading comprehension, and more. Built with Docker, works offline on a local network.

**[Installation guide →](https://mnavas.github.io/quizbuilder-page/pages/install.html)** · [Examples](https://mnavas.github.io/quizbuilder-page/pages/examples.html) · [Website](https://mnavas.github.io/quizbuilder-page)

![Your tests](docs/screenshots/tests.png)

| A student taking a test | A live game on the big screen |
|---|---|
| ![Student view](docs/screenshots/student.png) | ![Live game](docs/screenshots/live.png) |

---

## Quick start

### 1. Prerequisites

- **Docker Desktop** — [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/)
- **Python 3** — [python.org/downloads](https://www.python.org/downloads/)

On Linux both can be installed in one step:
```bash
curl -fsSL https://get.docker.com | sh && sudo apt install python3
```

### 2. Download QuizBuilder

```bash
git clone https://github.com/mnavas/quizbuilder.git
cd quizbuilder
```

No Git? Download the [ZIP from GitHub](https://github.com/mnavas/quizbuilder/archive/refs/heads/main.zip) and extract it.

### 3. Install & configure

```bash
# Mac / Linux
./quizbuilder install

# Windows
quizbuilder install
```

The installer checks Docker, sets up passwords, generates a secret key, and starts the server.
Just answer two prompts: your admin email and password. Everything else is automatic.

### 4. Open in your browser

```
http://localhost:3000
```

Log in with the admin email and password you entered during setup.

---

## Daily commands

All commands are run from inside the `quizbuilder` folder.
On **Mac / Linux** prefix with `./` — e.g. `./quizbuilder start`.

| Action | Command |
|--------|---------|
| Start server | `quizbuilder start` |
| Stop server | `quizbuilder stop` |
| Restart | `quizbuilder restart` |
| View logs | `quizbuilder logs` |
| Check status | `quizbuilder status` |
| Update to latest | `quizbuilder update` |
| Show network URLs | `quizbuilder hostname` |

---

## Access from other devices on your network

`quizbuilder start` prints two links: one for this computer (`http://localhost:3000`) and one
for every other device on your network (e.g. `http://192.168.1.20:3000`). Run
`quizbuilder hostname` (or `./quizbuilder hostname` on Mac/Linux) to see them again.

Starting with `docker compose up` instead? The web container prints the same two links once
it's ready; add `HOST_LAN_IP=<this computer's address>` to `.env` so it knows the network one.
It prints them when the container starts: if nothing changed, `docker compose up` keeps the
running containers and the links don't show again — `docker compose logs web` shows them.

Students open that URL in their browser — no installation needed on their device.

---

## Documentation

Full documentation is in [`docs/`](docs/) — start with the [overview](docs/overview.md).
Teachers: the [teacher guide](docs/teacher-guide.md) walks through making, sharing and grading a test.

- [Getting started](docs/getting-started.md) — install, configuration, first run
- [Question types](docs/question-types.md) · [Scoring](docs/scoring.md) · [Data model](docs/data-model.md)
- [Live game mode](docs/live-game.md) · [API reference](docs/api-reference.md) · [Deployment](docs/deployment.md)

---

## License

Released under the [GNU General Public License v3.0](LICENSE).
