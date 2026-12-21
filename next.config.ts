import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // "standalone" gera um servidor enxuto para a imagem Docker.
  output: "standalone",
};

export default nextConfig;
