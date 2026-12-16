# KayaHomes Real Estate

A responsive Nuxt 3 + Vue 3 frontend concept based on the supplied HomeQuest ERD.

## Included screens and interactions
- Customer marketplace at `/`
- Customer home after login at `/customer`
- Agent workspace at `/agent`
- Admin dashboard at `/dashboard`
- The authenticated account role routes users to `/customer`, `/agent`, or `/dashboard`
- Become an Agent application at `/portal`
- Homepage and property collection
- Search by keyword, city, address, and property type
- Filter by sale/rent and property category
- Property detail modal with features, image, and assigned agent
- Favorites loaded from and saved to the KayaHomes API
- Inquiry form with required-field, email, and phone validation
- Agent section
- Responsive desktop/tablet/mobile styling
- Marketplace listings and professional details loaded from the KayaHomes API

## Run locally
1. Install Node.js LTS.
2. Extract this folder.
3. Open a terminal in the project folder.
4. Run `npm install`
5. Run `npm run dev`
6. Open the local URL shown in the terminal (usually `http://localhost:3000`).

## KayaHomes API
1. Copy `.env.example` to `.env` and set `NUXT_PUBLIC_API_BASE` to the API base URL.
2. Ask the API administrator to allow the frontend origin (for local development, `http://localhost:3000`) in CORS.
3. Customer registration on `/` requires email verification before login. Open `/portal` to register a professional, verify the email code, then upload the supported Government ID and PRC ID files. A logged-in professional can return to `/portal` to resume document uploads.
4. Admins can review submitted IDs and listings at `/dashboard`. Both professional ID documents must be approved before approving the professional.

## Notes
- Marketplace listings, favorites, inquiries, and viewing requests use the configured API. No sample listings are shown when the API is unavailable.
- Images and Google Fonts load from external URLs and need an internet connection.
- API-backed authentication and review actions require the configured backend. Frontend role routing is not access control; the API must enforce permissions.
