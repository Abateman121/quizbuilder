// Starts the Next.js server, then prints the two links people actually need.
// (Next's own "Network:" line shows the container's address, which no other
// device can use.) HOST_LAN_IP comes from ./quizbuilder start or from .env.
const port = process.env.PUBLIC_PORT || process.env.PORT || "3000";
const lan = (process.env.HOST_LAN_IP || "").trim();

require("./server.js");

async function announce() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/login`);
      if (res.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  const lines = [
    "",
    "  QuizBuilder is ready",
    `  On this computer:  http://localhost:${port}`,
    lan
      ? `  On your network:   http://${lan}:${port}   (phones, tablets, other computers)`
      : "  On your network:   run ./quizbuilder hostname to see the link, or set HOST_LAN_IP in .env",
    "",
  ];
  console.log(lines.join("\n"));
}
announce();
