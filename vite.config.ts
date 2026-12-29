import {gameSite} from './tools/site.ts'
import {defineConfig} from 'vite'
export default defineConfig({
  base:'./',
  plugins:[gameSite()],
  server:{hmr:false,host:'127.0.0.1', port:5173, strictPort:true, fs:{strict:true,allow:['.']}, watch:{ignored:['**/artifacts/**','**/tools/**','**/release/**']}},
  preview:{host:'127.0.0.1',port:4173,strictPort:true},
  build:{
    copyPublicDir:false,
    target:'es2022',assetsInlineLimit:0,chunkSizeWarningLimit:1500,
    // Keep the 3D runtime cached as the island and handling evolve.
    rolldownOptions:{output:{codeSplitting:{groups:[{name:'three',test:/node_modules[\\/]three[\\/]/}]}}},
  },
})
