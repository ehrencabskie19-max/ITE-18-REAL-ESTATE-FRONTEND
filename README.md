# KayaHomes Real Estate

A responsive Nuxt 3 + Vue 3 frontend concept based on the supplied HomeQuest ERD.

## Included screens and interactions
- Customer marketplace at `/`
- Customer home after demo login at `/customer`
- Agent workspace at `/agent`
- Admin dashboard at `/dashboard`
- Demo role selection at login routes customers to `/customer`, agents to `/agent`, and admins to `/dashboard`
- Become an Agent application at `/portal`
- Homepage and property collection
- Search by keyword, city, address, and property type
- Filter by sale/rent and property category
- Property detail modal with features, image, and assigned agent
- Favorites toggle using Pinia state
- Inquiry form with required-field, email, and phone validation
- Agent section
- Responsive desktop/tablet/mobile styling
- Demo data reflecting `users`, `agents`, `properties`, `property_images`, `property_features`, `favorites`, and `inquiries`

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
3. Customer registration on `/` requires email verification before login. Open `/portal` to register a professional, verify the email code, then upload the supported Government ID and PRC ID files.
4. Admins can review submitted IDs and listings at `/dashboard`. Both professional ID documents must be approved before approving the professional.

## Notes
- This is a frontend prototype. Property listings, agents, favorites, and inquiries use sample/in-memory data.
- Inquiries are not sent to an email address and are not persisted in a database.
- Images and Google Fonts load from external URLs and need an internet connection.
- API-backed authentication and review actions require the configured backend. Frontend role routing is not access control; the API must enforce permissions. Agent selection and some portal data remain demo-only.
- Connect a backend API and database for persistent data before production use.
- All sample property names, prices, agents, and license numbers are illustrative placeholders.
