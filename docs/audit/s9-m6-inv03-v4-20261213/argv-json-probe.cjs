// Offline serializer interoperability only; never opens a service.
const fs=require('node:fs');if(process.argv[2]==='--json'){for(const f of process.argv.slice(3))JSON.parse(fs.readFileSync(f,'utf8'));console.log(JSON.stringify({parsed:true}));}else console.log(JSON.stringify(process.argv.slice(2)));
