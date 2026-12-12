function r(e){return e.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,80)}const l=(e,a)=>`${r(e)}-${r(a.trim())}`;export{l as r};
