/** @type {import('next').NextConfig} */
const staticExport = process.env.PLEDGEKEEP_STATIC_EXPORT === "1";
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const config = {
  agentRules: false,
  outputFileTracingRoot: import.meta.dirname,
  ...(staticExport ? { output: "export", images: { unoptimized: true } } : {}),
  ...(basePath ? { basePath } : {}),
};

export default config;
