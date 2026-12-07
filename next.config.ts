import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Gốc dự án là chính thư mục app/. Không khai báo thì Next đi tìm lockfile ở thư mục cha và có thể chọn nhầm gốc.
  turbopack: { root: __dirname },
  // Ẩn nút tròn của Next ở góc trái dưới: nó đè lên hàng tài khoản trong sidebar.
  devIndicators: false,
  // Vercel: ship the synthetic CSV with the data route (it is read from disk at request time).
  outputFileTracingIncludes: { '/api/data': ['./data/metro_water_alarm_response_flat.csv'] },
  // Temporary public link for the presentation (Cloudflare quick tunnel): let the dev server answer that origin.
  allowedDevOrigins: ['*.trycloudflare.com'],
};

export default nextConfig;
