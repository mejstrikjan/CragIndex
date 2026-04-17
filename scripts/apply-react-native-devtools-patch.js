"use strict";

const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const targetFile = path.join(
  repoRoot,
  "node_modules",
  "@react-native",
  "debugger-shell",
  "dist",
  "node",
  "index.js",
);

if (!fs.existsSync(targetFile)) {
  console.log(
    "[react-native-devtools-patch] Skipping: target package is not installed.",
  );
  process.exit(0);
}

let source = fs.readFileSync(targetFile, "utf8");

if (source.includes("async function prepareLinuxDebuggerShell(")) {
  console.log("[react-native-devtools-patch] Patch already applied.");
  process.exit(0);
}

function replaceOrFail(searchValue, replaceValue, label) {
  if (!source.includes(searchValue)) {
    console.error(
      `[react-native-devtools-patch] Expected snippet not found: ${label}`,
    );
    process.exit(1);
  }
  source = source.replace(searchValue, replaceValue);
}

replaceOrFail(
  'const { spawn } = require("cross-spawn");\nconst path = require("path");',
  'const { spawn } = require("cross-spawn");\n' +
    'const fs = require("fs");\n' +
    'const os = require("os");\n' +
    'const path = require("path");',
  "fs/os imports",
);

replaceOrFail(
  "  const [binaryPath, baseArgs] = getShellBinaryAndArgs(\n" +
    "    flavor,\n" +
    "    prebuiltBinaryPath,\n" +
    "  );",
  "  const [binaryPath, baseArgs] = await getShellBinaryAndArgs(\n" +
    "    flavor,\n" +
    "    prebuiltBinaryPath,\n" +
    "  );",
  "spawn launcher await",
);

replaceOrFail(
  "    const [binaryPath, baseArgs] = getShellBinaryAndArgs(\n" +
    "      flavor,\n" +
    "      prebuiltBinaryPath,\n" +
    "    );",
  "    const [binaryPath, baseArgs] = await getShellBinaryAndArgs(\n" +
    "      flavor,\n" +
    "      prebuiltBinaryPath,\n" +
    "    );",
  "prepare launcher await",
);

replaceOrFail(
  'function getShellBinaryAndArgs(flavor, prebuiltBinaryPath) {\n' +
    '  switch (flavor) {\n' +
    '    case "prebuilt":\n' +
    '      return [\n' +
    '        require("fb-dotslash"),\n' +
    '        [prebuiltBinaryPath ?? DEVTOOLS_BINARY_DOTSLASH_FILE],\n' +
    "      ];\n" +
    '    case "dev":\n' +
    '      return [require("electron"), [require.resolve("../electron")]];\n' +
    "    default:\n" +
    '      throw new Error(`Unknown flavor: ${flavor}`);\n' +
    "  }\n" +
    "}\n",
  'async function getShellBinaryAndArgs(flavor, prebuiltBinaryPath) {\n' +
    '  switch (flavor) {\n' +
    '    case "prebuilt":\n' +
    '      if (process.platform === "linux") {\n' +
    '        return await prepareLinuxDebuggerShell(prebuiltBinaryPath);\n' +
    "      }\n" +
    "      return [\n" +
    '        require("fb-dotslash"),\n' +
    '        [prebuiltBinaryPath ?? DEVTOOLS_BINARY_DOTSLASH_FILE],\n' +
    "      ];\n" +
    '    case "dev":\n' +
    '      return [require("electron"), [require.resolve("../electron")]];\n' +
    "    default:\n" +
    '      throw new Error(`Unknown flavor: ${flavor}`);\n' +
    "  }\n" +
    "}\n" +
    "async function prepareLinuxDebuggerShell(prebuiltBinaryPath) {\n" +
    "  const relativeBinaryPath = getLinuxPrebuiltRelativeBinaryPath();\n" +
    "  if (relativeBinaryPath == null) {\n" +
    "    return [\n" +
    '      require("fb-dotslash"),\n' +
    "      [prebuiltBinaryPath ?? DEVTOOLS_BINARY_DOTSLASH_FILE],\n" +
    "    ];\n" +
    "  }\n" +
    "  const cachedBinaryPath = findCachedDotSlashBinary(\n" +
    '    path.join(os.homedir(), ".cache", "dotslash"),\n' +
    "    relativeBinaryPath,\n" +
    "  );\n" +
    "  if (cachedBinaryPath == null) {\n" +
    "    return [\n" +
    '      require("fb-dotslash"),\n' +
    "      [prebuiltBinaryPath ?? DEVTOOLS_BINARY_DOTSLASH_FILE],\n" +
    "    ];\n" +
    "  }\n" +
    "  const sourceDir = path.dirname(cachedBinaryPath);\n" +
    "  const targetDir = path.join(\n" +
    "    os.tmpdir(),\n" +
    '    `react-native-devtools-${process.arch}`,\n' +
    "  );\n" +
    "  fs.rmSync(targetDir, { recursive: true, force: true });\n" +
    "  fs.cpSync(sourceDir, targetDir, { recursive: true });\n" +
    "  fs.renameSync(\n" +
    '    path.join(targetDir, "React Native DevTools"),\n' +
    '    path.join(targetDir, "ReactNativeDevTools"),\n' +
    "  );\n" +
    '  return [path.join(targetDir, "ReactNativeDevTools"), ["--no-sandbox"]];\n' +
    "}\n" +
    "function getLinuxPrebuiltRelativeBinaryPath() {\n" +
    "  switch (process.arch) {\n" +
    '    case "x64":\n' +
    "      return path.join(\n" +
    '        "React Native DevTools-linux-x64",\n' +
    '        "React Native DevTools",\n' +
    "      );\n" +
    '    case "arm64":\n' +
    "      return path.join(\n" +
    '        "React Native DevTools-linux-arm64",\n' +
    '        "React Native DevTools",\n' +
    "      );\n" +
    "    default:\n" +
    "      return null;\n" +
    "  }\n" +
    "}\n" +
    "function findCachedDotSlashBinary(cacheRoot, relativeBinaryPath) {\n" +
    "  if (!fs.existsSync(cacheRoot)) {\n" +
    "    return null;\n" +
    "  }\n" +
    "  const stack = [cacheRoot];\n" +
    "  while (stack.length > 0) {\n" +
    "    const currentDir = stack.pop();\n" +
    "    const candidatePath = path.join(currentDir, relativeBinaryPath);\n" +
    "    if (fs.existsSync(candidatePath)) {\n" +
    "      return candidatePath;\n" +
    "    }\n" +
    "    for (const dirent of fs.readdirSync(currentDir, { withFileTypes: true })) {\n" +
    "      if (dirent.isDirectory()) {\n" +
    "        stack.push(path.join(currentDir, dirent.name));\n" +
    "      }\n" +
    "    }\n" +
    "  }\n" +
    "  return null;\n" +
    "}\n",
  "launcher implementation",
);

fs.writeFileSync(targetFile, source);

console.log("[react-native-devtools-patch] Patch applied.");
