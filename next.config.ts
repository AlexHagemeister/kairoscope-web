import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // next dev otherwise writes an AGENTS.md into the repo, from two separate
  // features. Agent instructions for this project live in CLAUDE.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // next dev otherwise draws its round indicator in a bottom corner, where it
  // covers controls at phone width. Errors still show.
  devIndicators: false,
  // Agent worktrees sit inside the main checkout, so Next would otherwise find
  // two lockfiles and may take the outer folder as the project.
  turbopack: { root: import.meta.dirname },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "X-Content-Type-Options", value: "nosniff" }],
      },
    ];
  },
  // The static site answered these two addresses with a redirect to "/".
  async redirects() {
    return [
      { source: "/index.html", destination: "/", permanent: true },
      { source: "/index", destination: "/", permanent: true },
    ];
  },
};

export default nextConfig;
