const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
const host = '127.0.0.1:4173';
http.createServer((req,res)=>{
  const target = req.url.split('?')[0];
  if(req.headers.host!==host || req.method!=='GET' || !/^\/[a-zA-Z0-9_./-]*$/.test(target) || target.includes('..')){
    res.writeHead(403).end(); return;
  }
  const file = target==='/config.js' ? path.join(__dirname,'demo.js') :
    path.join(__dirname,'../../frontend',target==='/'?'index.html':target);
  const mime = types[path.extname(file)];
  if(!mime){res.writeHead(404).end(); return;}
  fs.readFile(file,(err,data)=>{
    if(err){res.writeHead(404).end(); return;}
    res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'none'; form-action 'none'; frame-ancestors 'none'"});
    res.end(data);
  });
}).listen(4173,'127.0.0.1',()=>console.log('NARNIA demo http://'+host+'/'));
