import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// بناء لوحة الأدمن المنفصلة — مخرجاتها dist-admin (تُنشر كمشروع Vercel مستقل).
// يعيد تسمية admin.html إلى index.html بعد الكتابة حتى يفتح جذر النطاق اللوحة مباشرة.
// @ts-ignore — لا توجد تعريفات أنواع Node في المشروع
import { renameSync, existsSync } from 'node:fs'
// @ts-ignore — لا توجد تعريفات أنواع Node في المشروع
import { resolve } from 'node:path'

function adminIndexPlugin() {
  return {
    name: 'admin-index',
    writeBundle() {
      const from = resolve('dist-admin/admin.html')
      const to = resolve('dist-admin/index.html')
      if (existsSync(from)) renameSync(from, to)
    },
  }
}

export default defineConfig({
  plugins: [react(), adminIndexPlugin()],
  build: {
    outDir: 'dist-admin',
    emptyOutDir: true,
    rollupOptions: {
      input: { index: 'admin.html' },
    },
  },
})
