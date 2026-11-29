// Side-effect module: import it FIRST in every command-line entry point.
// Next.js loads .env by itself; tsx scripts do not, so this does it for them.
import { existsSync } from "node:fs";
import path from "node:path";

const major = Number(process.versions.node.split(".")[0]);
if (major < 22) {
  console.error(
    `vc-intel needs Node.js 22 or newer. This is Node ${process.versions.node}.\n` +
      "Install the current LTS from https://nodejs.org, open a new terminal, and check with: node -v",
  );
  process.exit(1);
}

// Values already set in the environment win over the file (Node's loadEnvFile does not override).
const file = path.resolve(process.cwd(), ".env");
if (existsSync(file)) process.loadEnvFile(file);
