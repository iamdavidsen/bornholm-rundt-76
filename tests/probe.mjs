import {createServer} from 'node:http'
import {openBrowser,gpuInfo} from './browser.mjs'
const http=createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<title>Local graphics test</title>')})
http.listen(0,'127.0.0.1')
await new Promise(r=>http.once('listening',r))
try {
  for(const backend of process.argv.slice(2)){
    const {page,browser}=await openBrowser({backend})
    try {
      await page.goto('http://127.0.0.1:'+http.address().port)
      console.log(backend,await gpuInfo(page))
    }finally{await browser.close()}
  }
}finally{http.close()}
