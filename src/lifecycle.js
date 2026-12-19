// The generation gate makes asynchronous audio opens and worker responses
// independent: a cancelled source cannot publish frames into its replacement.
export class FrameGate {
 constructor(){this.session=0;this.epoch=0;this.next=0;this.pending=null;}
 restart(){this.session++;this.invalidate();return this.session;}
 invalidate(){this.epoch++;this.pending=null;}
 begin(session,now){if(session!==this.session||this.pending)return null;return this.pending={session,epoch:this.epoch,seq:++this.next,started:now};}
 matches(token){const p=this.pending;return !!p&&!!token&&p.session===token.session&&p.epoch===token.epoch&&p.seq===token.seq;}
 finish(token){if(!this.matches(token))return false;this.pending=null;return true;}
 expired(now,limit=1200){return !!this.pending&&now-this.pending.started>limit;}
}
