import type { NextConfig } from "next";

// 강아지 사진을 읽는 서버(tools/dog-model). 브라우저는 이 주소를 모르고 /api/dog-look만 부른다
const DOG_LOOK_URL = process.env.DOG_LOOK_URL || "http://127.0.0.1:8100";

const nextConfig: NextConfig = {
  // 배포용 Docker 이미지에 필요한 파일만 모은다 (frontend/Dockerfile)
  output: "standalone",
  // Cache Components 꺼둠 (partialPrefetching은 cacheComponents가 필요해서 함께 제거)
  cacheComponents: false,
  async rewrites() {
    return [{ source: "/api/dog-look", destination: `${DOG_LOOK_URL}/look` }];
  },
  // 사진 읽기는 30초(기본값)가 넘을 수 있다
  experimental: { proxyTimeout: 120_000 },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
