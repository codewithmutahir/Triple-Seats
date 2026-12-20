import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { FlatCompat } from "@eslint/eslintrc";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ESLint 9 flat config. Pehle .eslintrc.json (next/core-web-vitals) tha, wahi rules yahan load hote hain.
const compat = new FlatCompat({ baseDirectory: __dirname });

export default [
  { ignores: [".next/**", "node_modules/**", "test-results/**", "out/**"] },
  ...compat.extends("next/core-web-vitals")
];
