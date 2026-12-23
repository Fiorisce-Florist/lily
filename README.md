# Fiorisce - E-Commerce Florist Website

Modern e-commerce platform for Fiorisce Florist built with Next.js 16, TypeScript, and Prisma.

## Tech Stack

- **Framework**: Next.js 16 with App Router
- **Language**: TypeScript
- **Database**: PostgreSQL with Prisma ORM
- **Authentication**: Better Auth with email/password and Google
- **Payments**: DOKU Checkout
- **Analytics**: Mixpanel
- **Styling**: Tailwind CSS
- **Code Quality**: ESLint, Prettier

## Architecture

### Project Structure

```text
src/app/          Routes, Server Action adapters, and API adapters
src/modules/      Feature UI and client hooks
src/components/   Shared UI primitives and elements
src/server/       Server-only services, queries, authorization, and jobs
src/lib/          Pure business rules, DTO validators, and integration utilities
prisma/           Schema and committed migrations
tests/            Browser scenarios and historical schema fixture
```

See [Architecture](ARCHITECTURE.md) for dependency boundaries and [Reliability release](docs/reliability-release.md) for scheduler setup, migrations, payment recovery, and verification.

### Key Modules

1. **Authentication & Authorization** - User login/register, OAuth (Google), RBAC
2. **Product Catalogue** - Product listing, categories, search, filters, tags
3. **Shopping Cart & Checkout** - Cart management, checkout flow, address management
4. **Payment Integration** - DOKU Checkout with signed payment notifications
5. **Order Management** - Order tracking, status updates, history
6. **Admin Dashboard** - Product/Order/User CRUD, reports, logs

## Database Schema

PostgreSQL database with users, products, categories, carts, addresses, orders, payments, news, and operational settings. See `prisma/schema.prisma`.

## Getting Started

### Prerequisites

- Node.js 20+
- PostgreSQL 14+

### Installation

1. Install dependencies

```bash
npm install
```

2. Setup environment variables

```bash
cp .env.example .env
```

Edit `.env`:

- `DATABASE_URL`: PostgreSQL connection
- `NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_URL`, `AUTH_SECRET`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`, `DOKU_IS_PRODUCTION`
- Cloudflare R2, Resend, Mixpanel, and optional OpenRouter values as documented in `.env.example`. See [R2 migration](docs/r2-migration.md) for setup, verification and Cloudinary cutover.

3. Setup database

```bash
npx prisma migrate dev
npx prisma generate
```

4. Run development server

```bash
npm run dev
```

Visit `http://localhost:3000`

## Development

### Code Quality

```bash
npm run lint
npm run test
npx tsc --noEmit
npm run build
```

### Database

```bash
npx prisma studio    # Open database GUI
npx prisma migrate dev --name migration_name
```

## Deployment

Deploy on Vercel or another Node.js host with a PostgreSQL database. Apply committed Prisma migrations before promoting a release.

## License

Private - Fiorisce Florist © 2026
