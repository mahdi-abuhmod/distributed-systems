"""Destructive rehearsal for an isolated demo only. Run with --erase-demo to confirm."""
from live import *
if sys.argv[1:]!=['--erase-demo']:sys.exit("Requires --erase-demo")
def act(action):
 x=send(action)
 assert 'Error' not in x['result'],x['result']
ready()
act('quorum');time.sleep(14);print('Metadata after quorum loss',read()['error'])
act('up');ready()
act('stop');time.sleep(3);act('up');ready()
act('reset');time.sleep(4)
x=wait(lambda x:not x['error'] and x['cluster'].get('ready') and all(r['end']==0 for r in x['cluster']['rows']))
print('Reset verified',x['cluster'])
act('sample')
wait(lambda x:len(x['events'])==12)
