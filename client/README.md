# GrowEasy CSV Importer — Frontend (`client/`)

This is the **Next.js 15** frontend for the GrowEasy AI CSV Importer. It provides a drag-and-drop file upload interface, a virtualized CSV preview table, a real-time AI mapping progress screen, and a results dashboard with export.

---

## Tech Stack

| Technology | Purpose |
|---|---|
| Next.js 15 (App Router) | React framework with server components |
| TypeScript | Type safety |
| Tailwind CSS v3 | Utility-first styling |
| Framer Motion | Animations and transitions |
| TanStack Virtual | Virtualized table for large row sets |
| shadcn/ui (Radix + CVA) | Accessible UI primitives |
| Lucide React | Icon library |

---

## Project Structure

```
client/
├── src/
│   ├── app/
│   │   ├── page.tsx           # Main page: all three steps in one component
│   │   ├── layout.tsx         # Root layout, Google Fonts, metadata
│   │   └── globals.css        # Tailwind base + custom animations
│   ├── components/
│   │   ├── table/
│   │   │   └── VirtualizedTable.tsx   # Flexbox-based virtual scroll table
│   │   ├── ui/
│   │   │   ├── animated-download.tsx  # Animated upload/mapping progress indicator
│   │   │   ├── button.tsx             # Radix Slot + CVA button component
│   │   │   └── hand-writing-text.tsx  # SVG path-draw animated title
│   │   └── upload/
│   │       └── FileDropzone.tsx       # Drag-and-drop file input
│   ├── hooks/
│   │   └── useCsvParser.ts            # PapaParse wrapper for CSV preview
│   ├── lib/
│   │   └── utils.ts                   # cn() Tailwind merge helper
│   └── types/
│       └── index.ts                   # JobStatusResponse, JobResultResponse types
├── .env                       # NEXT_PUBLIC_API_URL
├── next.config.ts
├── tailwind.config.ts
├── tsconfig.json
└── package.json
```

---

## App Flow (UI Steps)

```mermaid
stateDiagram-v2
    [*] --> Step1_Upload: App loads
    Step1_Upload --> Step1_Preview: File dropped / selected
    Step1_Preview --> Step2_Mapping: "Confirm & Map via AI" clicked
    Step2_Mapping --> Step2_Mapping: Polling /status every 3s
    Step2_Mapping --> Step3_Results: status === "done"
    Step2_Mapping --> Step1_Upload: status === "failed"
    Step3_Results --> Step1_Upload: "Upload Another File"
    Step3_Results --> [*]: Export CSV downloaded
```

### Step 1 — Upload & Preview
- User drags or selects a `.csv` file
- `useCsvParser` parses the first 100 rows client-side using PapaParse
- `VirtualizedTable` renders the preview with TanStack Virtual (handles 10,000+ rows without lag)
- User clicks **"Confirm & Map via AI"**

### Step 2 — AI Mapping Progress
- `FileDropzone` requests a presigned S3 URL from the API
- CSV is uploaded directly from the browser to S3 (bypasses the server for large files)
- `POST /api/import/start` triggers parsing and SQS batching
- `AnimatedDownload` component plays during processing
- Status is polled every **3 seconds** from `/api/import/:jobId/status`
- Live ETA is computed from elapsed time and batch progress

### Step 3 — Results Dashboard
- Summary cards: Total / Imported / Skipped counts
- Full results table with all CRM fields
- Skipped rows accordion with reason + raw data
- **Export CSV** button downloads imported records

---

## Running Locally

```bash
# Install dependencies
npm install

# Start development server (Turbopack)
npm run dev

# Type check
npx tsc --noEmit

# Build for production
npm run build
```

The app runs at **http://localhost:3000**

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | Backend Express API base URL |

Create `client/.env`:
```env
NEXT_PUBLIC_API_URL=http://localhost:4000
```

---

## Key Components

### `VirtualizedTable.tsx`
- Uses `@tanstack/react-virtual` for `rowVirtualizer`
- Renders `div`-based flexbox rows (not `table`/`tr`/`td`) to avoid browser layout conflicts with absolute positioning
- Fixed column widths (`w-[200px] shrink-0`) on both header and body for pixel-perfect alignment

### `AnimatedDownload.tsx`
- Renders an animated progress indicator during the AI mapping phase
- Accepts `isAnimating: boolean` prop — set to `true` when `status === "mapping" | "uploading" | "queued"`
- Uses Framer Motion for all animations

### `FileDropzone.tsx`
- HTML5 drag-and-drop with `onDrop` handler
- Validates `.csv` extension
- Shows file name + size after selection

### `useCsvParser.ts`
- Wraps PapaParse for client-side CSV preview
- Returns `{ parsePreview, parsing, error }`
- Only parses first 100 rows to keep preview fast

---

## Linting & Type Safety

```bash
# ESLint
npm run lint

# TypeScript strict check
npx tsc --noEmit
```
