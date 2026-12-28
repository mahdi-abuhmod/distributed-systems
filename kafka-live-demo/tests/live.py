import urllib.request as u,json,time,sys
url='http://127.0.0.1:8787/'
def read():return json.load(u.urlopen(url+'state',timeout=6))
def wait(ok,n=100):
 for _ in range(n):
  try:
   x=read()
   if ok(x):return x
  except OSError:pass
  time.sleep(1)
 raise Exception(str(read())[:1400])
def ready():return wait(lambda x:not x['error'] and x['cluster'].get('ready'))
def send(a,**kw):
 print(a,kw,flush=True)
 u.urlopen(u.Request(url+'action',json.dumps(dict(dict(action=a,id='102',keyed='true',value='Paid',ack='all',confirm=a),**kw)).encode(),{'X-Cafe':'1'}))
 time.sleep(.4)
 x=wait(lambda x:not x['busy'])
 print(x['result'],x['host'],x['lanes'],flush=True)
 return x
if __name__=='__main__':
 x=ready();print(x['cluster'])
 send('create');send('sample')
 x=wait(lambda x:len(x['events'])>=12)
 print(x['events'][:12])
 for a in ['0','1','all']:send('send',ack=a,keyed='false')
 for g in ['kitchen','analytics','kitchen']:send('join',group=g)
 time.sleep(7);print(read()['cluster']['groups'])
 send('leave',group='kitchen')
 send('normal');send('crash')
 x=ready();l=x['cluster']['rows'][0]['leader']
 send('fail'+str(l))
 x=wait(lambda x:not x['error'] and len(x['cluster']['nodes'])==2)
 print(x['cluster']);send('send')
 send('min',min='3');time.sleep(2);send('probe');send('min',min='2')
 send('up');print(ready()['cluster']);send('replay')
