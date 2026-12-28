import sys,re,glob,gzip,base64,os
src,dst=sys.argv[1:3]
for f in glob.glob(src+'/mcp-Claude_Browser-javascript_tool-*.txt'):
    m=re.search(r'TAKE:(\w+):([A-Za-z0-9+/=]+):END',open(f,encoding='utf8').read())
    if m: open(f'{dst}/{m[1]}.wav','wb').write(gzip.decompress(base64.b64decode(m[2])))
