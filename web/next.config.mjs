/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // The standalone image doesn't ship `sharp`, so on-the-fly image
  // optimisation fails there; our images are small static icons anyway.
  images: { unoptimized: true },
  async rewrites() {
    // Proxy all /api/v1/* requests to the API container on the internal Docker network.
    // This means the browser always calls the same origin (port 3000) and never needs
    // direct access to port 8000 — eliminating all CORS and firewall issues.
    return [
      {
        source: "/api/v1/:path*",
        // API_INTERNAL_URL lets a local dev server point elsewhere (default: the compose service).
        destination: `${process.env.API_INTERNAL_URL || "http://api:8000"}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
