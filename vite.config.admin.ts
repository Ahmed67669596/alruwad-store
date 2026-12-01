import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// بناء لوحة الأدمن المنفصلة — مخرجاتها dist-admin (تُنشر كمشروع Vercel مستقل).
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist-admin',
    emptyOutDir: true,
    rollupOptions: {
      input: { index: 'admin.html' },
    },
  },
})
