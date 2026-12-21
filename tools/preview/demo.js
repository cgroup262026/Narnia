// Loaded exclusively by the local preview server in place of the production config.
(()=>{
  window.NARNIA = {api:'/demo',region:'demo'};
  document.title='[Local demo] '+document.title;
  if(document.body.classList.contains('login')){
    document.querySelector('[type=email]').value='demo@example.com';
    document.querySelector('[type=password]').value='Preview123!';
    document.querySelector('.card p').textContent='Local demo · Use the sample login';
  }
  const today = new Date().toISOString().slice(0,10);
  const state = JSON.parse(sessionStorage.demoState || 'null') || {
    name:'Roei',users:[{name:'Demo',id:'1'}],logins:1,
    categories:'Tops Bottoms Dresses Jumpsuits Outerwear Sweaters Shoes Bags Activewear'.split(' '),
    styles:[...'Casual Classic Elegant Formal Minimalist Streetwear Sporty Vintage Bohemian'.split(' '),'Business Casual'],
    items:[['tee.png','T-shirt','Tops','White'],['jeans.png','Jeans','Bottoms','Blue'],['sneakers.png','Sneakers','Shoes','White'],['jacket.svg','Jacket','Outerwear','Black']].map(([file,name,category,color],i)=>({
      id:String(i),image:'/assets/images/clothing/'+file,name,category,color,style:'Casual',season:'Spring, Fall',favorite:i===0
    })),
    looks:[{ids:['0','1','2'],occasion:'Casual',dates:[today],favorite:true}]
  };
  const save=()=>{sessionStorage.demoState=JSON.stringify(state)};
  if (!state.accessoriesAdded) {
    for(const name of ['Scarves','Hats','Belts','Sunglasses']) {
      if(!state.categories.includes(name)) state.categories.push(name);
    }
    state.accessoriesAdded = true;
    save();
  }
  if (!state.extraGarmentsAdded) {
    const additions = [
      ['dress', 'Emerald dress', 'Dresses', 'Green', 'Elegant', 'Spring, Summer', '/assets/images/clothing/dress.svg'],
      ['scarf', 'Blue scarf', 'Scarves', 'Blue', 'Classic', 'Fall, Winter', '/assets/images/clothing/scarf.svg'],
      ['shirt', 'White button-down', 'Tops', 'White', 'Formal', 'Spring, Fall', '/assets/images/clothing/shirt.svg'],
      ['trousers', 'Tailored trousers', 'Bottoms', 'Black', 'Classic', 'Fall, Winter', '/assets/images/clothing/trousers.svg'],
      ['flats', 'Ballet flats', 'Shoes', 'Pink', 'Elegant', 'Spring, Summer', '/assets/images/clothing/flat.svg']
    ];
    for (const [id,name,category,color,style,season,image] of additions) {
      state.items.push({id:'demo-'+id,name,category,color,style,season,image,favorite:false});
    }
    state.extraGarmentsAdded = true;
    save();
  }
  let draft;
  const respond=data=>({ok:true,status:200,json:async()=>data});
  window.fetch=async(url,opts={})=>{
    if(url.startsWith('https://cognito-idp.demo.')) {
      if(opts.headers?.['X-Amz-Target']?.endsWith('.InitiateAuth')) {
        return respond({AuthenticationResult:{IdToken:'local-preview'}});
      }
      return {ok:false,status:400,json:async()=>({
        __type:'InvalidParameterException',
        message:'The local demo does not send email codes. Use the sample login, or register on the deployed website.'
      })};
    }
    if(url==='/demo/photo' && draft){
      const bitmap=await createImageBitmap(opts.body.get('file'));
      const c=document.createElement('canvas'), scale=Math.min(1,640/Math.max(bitmap.width,bitmap.height));
      c.width=bitmap.width*scale; c.height=bitmap.height*scale;
      c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height);
      bitmap.close();
      state.items.unshift({...draft,image:c.toDataURL('image/jpeg',0.8)});
      save(); return respond({});
    }
    const body=JSON.parse(opts.body||'{}');
    const [,prefix,route,id]=url.split('/');
    if(prefix!=='demo') throw Error('Offline preview only');
    if(route==='uploads'){
      if (body.purpose==='autofill') throw Error('AI is offline in this demo. You can enter the details manually.');
      draft={...body,id:crypto.randomUUID()};
      return respond({id:draft.id,fields:{},url:'/demo/photo'});
    }
    if(route==='jobs') return respond({state:'ready',imageMode:'original'});
    if(route==='items'){
      if(opts.method==='DELETE'){
        state.items=state.items.filter(x=>x.id!==id);
        state.looks=state.looks.filter(x=>!x.ids.includes(id));
      } else Object.assign(state.items.find(x=>x.id===id),body);
    }
    if(route==='statistics'){
      const now=new Date();
      const periods={};
      for(const [period,offset] of [['All Time',null],['Last Month',1],['Last 3 Months',2]]){
        const start=offset===null?'':new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-offset,1)).toISOString().slice(0,10);
        const counts={};
        let wears=0;
        for(const look of state.looks) for(const day of look.dates) if(day>=start && (period!=='Last Month' || day<now.toISOString().slice(0,7)+'-01')){
          wears++;
          for(const id of look.ids) counts[id]=(counts[id]||0)+1;
        }
        periods[period]={counts,wears};
      }
      return respond({periods,favorites:state.looks.filter(l=>l.favorite).length});
    }
    if((route==='looks'||route==='history') && opts.method==='POST'){
      let look=state.looks.find(x=>x.occasion===body.occasion && x.ids.length===body.ids.length && x.ids.every(v=>body.ids.includes(v)));
      if(!look) state.looks.push(look={ids:body.ids,occasion:body.occasion,dates:[]});
      if(body.explanation) look.explanation=body.explanation;
      if('favorite' in body) look.favorite=body.favorite;
      if('worn' in body) look.dates=body.worn?[today]:[];
      save(); return respond(look);
    }
    if(route==='recommendations'){
      const pick=role=>{
        const matching=state.items.filter(item=>clothingRole(item)===role);
        return matching.find(item=>item.id===body.item) || matching[0];
      };
      const bases=[[pick('top'),pick('bottom')],[pick('full')]].filter(parts=>parts.every(Boolean));
      const extras=[...accessoryRoles].map(pick).filter(Boolean);
      const accessory=extras.find(item=>item.id===body.item);
      const looks=[];
      for(const base of bases) {
        for(const layer of [null,pick('layer')]) {
          const ids=[...base,layer,accessory,pick('shoes')].filter(Boolean).map(item=>item.id);
          if(body.item && !ids.includes(body.item)) continue;
          if(!looks.some(look=>String(look.ids)===String(ids)))
            looks.push({ids,explanation:'Local demo outfit · AI is offline.'});
        }
      }
      if(!looks.length) throw Error('Add a top and bottom, or a dress or jumpsuit.');
      looks.splice(3);
      return respond({looks});
    }
    if(route==='admin' && opts.method==='POST'){
      if(body.categories) Object.assign(state,body);
      else if(body.action==='delete') state.users=state.users.filter(x=>x.id!==body.id);
      else state.users.find(x=>x.id===body.id).blocked=body.action==='block';
    }
    save(); return respond(state);
  };
})();
