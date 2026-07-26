# One-time link

Ứng dụng Node.js tạo link chuyển hướng chỉ dùng được một lần.

## Chạy

Yêu cầu Node.js 18 trở lên:

```powershell
npm start
```

Sau đó mở `http://localhost:3000`.

Có thể đổi cổng:

```powershell
$env:PORT=8080
npm start
```

## Lưu ý triển khai

- Dữ liệu nằm trong `links.json`, vì vậy máy chủ cần ổ đĩa lưu trữ lâu dài.
- Chỉ chạy một tiến trình Node.js. Nếu cần nhiều tiến trình/máy chủ, hãy thay file JSON bằng PostgreSQL hoặc Redis với thao tác cập nhật nguyên tử.
- Khi chạy sau reverse proxy, proxy cần gửi `Host` và `X-Forwarded-Proto` chính xác để link được tạo đúng tên miền HTTPS.
