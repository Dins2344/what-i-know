import { migrate, startQueue } from "@app/db";
import { createApp } from "./app";

await migrate();
await startQueue();

const port = Number(process.env.API_PORT ?? 4000);
createApp().listen(port, () => console.log(`api listening on :${port}`));
