import { createServer } from "vite";

const HOST = "localhost";
const PORT = 3000;

try {
  const server = await createServer({
    server: {
      host: HOST,
      port: PORT,
      strictPort: true,
    },
  });
  await server.listen();
  server.printUrls();

  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    await server.close();
    process.exit(0);
  };
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
} catch (error) {
  if (error?.code === "EADDRINUSE") {
    console.error(`Tracefold Web could not start: ${HOST}:${PORT} is already in use.`);
  } else {
    console.error("Tracefold Web could not start.");
  }
  process.exit(1);
}
