# One-time link trên Vercel

Ứng dụng tạo link chuyển hướng chỉ dùng được một lần. Dữ liệu được lưu trên
Upstash Redis và được lấy/xóa bằng lệnh nguyên tử `GETDEL`.

## Biến môi trường

Upstash phải được kết nối với project Vercel và cung cấp:

- `KV_REST_API_URL`
- `KV_REST_API_TOKEN`

## Deploy

1. Đẩy mã nguồn lên GitHub.
2. Import repository vào Vercel.
3. Kết nối Upstash Redis.
4. Chọn **Deployments → Redeploy**.

Ứng dụng này chỉ dành cho Vercel, không lưu dữ liệu local.
