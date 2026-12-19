# Junta index.html, style.css y app.js en un solo HTML: python3 tools/inline.py <carpeta> <salida.html>
import sys,os
d=sys.argv[1]; h=open(os.path.join(d,'index.html')).read()
css=open(os.path.join(d,'style.css')).read(); js=open(os.path.join(d,'app.js')).read()
h=h.replace('<link rel="stylesheet" href="style.css">','<style>\n'+css+'</style>')
h=h.replace('<script src="app.js"></script>','<script>\n'+js.replace('</script','<\\/script')+'</script>')
open(sys.argv[2],'w').write(h)
