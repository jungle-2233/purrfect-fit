import type { NextConfig } from "next";

// 사진으로 3D 강아지를 만드는 서버(tools/dog-model의 dog_maker). 브라우저는 /api/dog-maker만 부른다
const DOG_MAKER_URL = process.env.DOG_MAKER_URL || "http://127.0.0.1:8200";

// 강아지 사진을 읽는 서버(tools/dog-model). 브라우저는 이 주소를 모르고 /api/dog-look만 부른다
const DOG_LOOK_URL = process.env.DOG_LOOK_URL || "http://127.0.0.1:8100";

const nextConfig: NextConfig = {
  // 배포용 Docker 이미지에 필요한 파일만 모은다 (frontend/Dockerfile)
  output: "standalone",
  // 상품 사진을 주는 CloudFront. 다른 주소의 사진까지 우리 서버가 줄여 주지 않게 이곳만 허용한다
  images: { remotePatterns: [new URL("https://d3n2vv3im4ryug.cloudfront.net/products/**")] },
  // Cache Components 꺼둠 (partialPrefetching은 cacheComponents가 필요해서 함께 제거)
  cacheComponents: false,
  async rewrites() {
    return [
      { source: "/api/dog-look", destination: `${DOG_LOOK_URL}/look` },
      { source: "/api/dog-maker/:path*", destination: `${DOG_MAKER_URL}/:path*` },
    ];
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
