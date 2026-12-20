# Website Quan Ly Nhat Ky Cong Viec + Cap Nhat Excel

Du an gom frontend React + backend Node.js + MongoDB + OCR/AI + cap nhat truc tiep file Excel goc.

## 1) Phan tich tai lieu dau vao

### File Excel LUONG_THANG_10.xlsx
Da kiem tra truc tiep workbook va xac nhan:
- Co 31 sheet, tu 01-10-2026 den 31-10-2026.
- Dong 3 cua sheet 01-10-2026: A TEN, B MB, C MSB, D LP, E VIB, F VP, G TP, H TECH, I BAC, J NAM, K MBV, L BIDV, M VIKKI, N SHB, O VCB, P GP, Q HD.
- Cong thuc duoc giu nguyen:
  - U4: COUNT(B:Q)
  - V4: COUNT(B:K)*15000+COUNT(L:Q)*10000

### Anh phieu mau
- Hien chua co file anh phieu trong workspace.
- He thong da co API OCR san sang nhan anh viet tay qua upload.

## 2) Cau truc thu muc

- frontend: React + Vite + Tailwind
- backend: Express + MongoDB + OCR + Excel update
- uploads: luu anh, file excel goc, file backup, file xuat
- database: de ban co the dat script/backup db

## 3) Cong nghe

- Frontend: React, Vite, Tailwind, React Router, Axios, Recharts
- Backend: Node.js, Express, Multer, Mongoose, Joi
- Excel: xlsx-populate (giu workbook goc, style va cong thuc)
- OCR/AI: tesseract.js local + co the cau hinh OpenAI API

## 4) Chay du an

### Backend
1. Vao backend
2. Tao file .env tu backend/.env.example
3. Cai package va chay

```bash
cd backend
npm install
npm run dev
```

Mac dinh backend: http://localhost:4000

### Frontend
1. Vao frontend
2. Tao file .env tu frontend/.env.example
3. Chay frontend

```bash
cd frontend
npm install
npm run dev
```

Mac dinh frontend: http://localhost:5173

## 5) MongoDB

Can MongoDB local dang chay:
- URI mac dinh: mongodb://127.0.0.1:27017/checksheet
- Doi trong backend/.env neu can.

## 6) Cau hinh AI

Trong backend/.env:
- AI_API_KEY: khoa API
- AI_MODEL: model AI
- AI_API_URL: endpoint responses

Neu khong co AI_API_KEY:
- He thong tu dong fallback qua OCR local (tesseract.js).

## 7) Quy tac mapping du lieu vao Excel

- MB -> B
- MSB -> C
- LP -> D
- VIB -> E
- ETAX/VP -> F
- TP -> G
- TECH/GTECH -> H
- BAC/BAC AI -> I
- NAM/NAM A -> J
- MBV -> K
- BIDV -> L
- VIKKI -> M
- SHB/MSHB -> N
- VCB -> O
- GP/GPP -> P
- HD/PHDV -> Q
- VNEID -> R
- Ghi chu (ngay sinh, SDT, BHĐ/BHX) -> S

Luu y:
- Khong ghi vao cot U, V.
- Khong ghi de du lieu cu.
- Tim dong trong tiep theo tu dong 4.
- Canh bao trung lap theo ten + ngay sinh/SDT trong ghi chu.
- Luon tao file backup truoc khi cap nhat.

## 8) Luong su dung chinh

1. Vao Quan ly Excel, upload file Excel goc.
2. Vao Nhap lieu AI:
   - Nhap text tu nhien hoac upload nhieu anh.
   - Kiem tra bang du lieu AI tra ve.
   - Sua tung o neu can.
   - Chon ngay, dia diem, file Excel.
   - Bam Xac nhan luu Excel.
3. He thong tra ve file da cap nhat de tai xuong.

## 9) API chinh

- GET /api/health
- POST /api/ai/parse-text
- POST /api/ai/parse-images
- GET /api/citizens
- POST /api/citizens/bulk
- GET /api/worklogs
- POST /api/worklogs
- GET /api/excel/sources
- POST /api/excel/upload-source
- POST /api/excel/update
- GET /api/excel/download/:fileName

## 10) Kiem thu theo 12 truong hop yeu cau

1. Nhap text co 3 nguoi: vao Nhap lieu AI, dung Parse van ban, kiem tra 3 dong.
2. Tai anh viet tay: upload nhieu anh trong Nhap lieu AI.
3. Nhan dien ngay sinh: xem cot ngay sinh va ghi chu.
4. SDT co so 0 dau: kiem tra giu nguyen dang chuoi.
5. Nhan dien MBV, LP, TP, VIB: kiem tra cot ung voi mapping.
6. ETAX ghi vao cot VP(F): kiem tra cot VP trong bang xem truoc va file xuat.
7. BHĐ/BHX vao ghi chu(S): kiem tra truong notes.
8. Ghi dung sheet theo ngay: chon workDate va doi chieu sheet DD-MM-YYYY.
9. Khong ghi de du lieu cu: doi chieu dong cu truoc/sau.
10. Khong mat cong thuc U,V: mo file xuat, kiem tra cong thuc van ton tai.
11. Xuat file va mo duoc: dung link download sau khi update.
12. Doi chieu file truoc/sau: so sanh file backup va file updated.

## 11) Ghi chu quan trong

- Du an da uu tien backend + Excel update that su, khong chi giao dien.
- De dat do chinh xac cao nhat voi chu viet tay kho, nen cau hinh AI_API_KEY.
- Voi truong hop khong chac chan, he thong tra uncertainFields de nguoi dung xac nhan.

## 12) Deploy frontend len Vercel

- Du an la monorepo: frontend React/Vite nam trong `frontend/`, backend Express nam trong `backend/`.
- File `vercel.json` o thu muc goc da cau hinh lenh cai dat, build va thu muc output cho Vercel.
- Khi tao project tren Vercel tu GitHub, khong can dat Root Directory; de nguyen thu muc goc va import repo nay.
- Them bien moi truong tren Vercel:

```text
VITE_API_BASE_URL=https://TEN-BACKEND-DEPLOYED/api
```

- Backend khong the chi deploy bang Vercel dung nhu dang chay local: backend can Node.js host hoac Render/Railway/VM, MongoDB cloud va disk/cloud storage cho file upload. Neu `VITE_API_BASE_URL` van la `http://localhost:4000/api`, frontend tren Vercel se khong goi duoc backend cua nguoi dung.
