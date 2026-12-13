import json, os, sys
from pathlib import Path

words = json.loads(Path(os.environ["TEMP"], "bfwords.json").read_text())
p, s = words[:18], words[18:]

def fmt(a):
    return ",".join(str(x) + "u" for x in a)

template = r"""
#include <stdint.h>
#include <stddef.h>
static const uint32_t ORIG_P[18]={%s};
static const uint32_t ORIG_S[1024]={%s};
static uint32_t P[18]; static uint32_t S[1024];
__attribute__((visibility("default"))) uint8_t scratch[8192];
static uint32_t F(uint32_t x){ return ((S[x>>24]+S[256+((x>>16)&255)]) ^ S[512+((x>>8)&255)]) + S[768+(x&255)]; }
static void enc(uint32_t *l, uint32_t *r){
  for(int i=0;i<16;i+=2){ *l^=P[i]; *r^=F(*l); *r^=P[i+1]; *l^=F(*r); }
  uint32_t tmp=*l; *l=(*r^P[17]); *r=(tmp^P[16]);
}
static void dec_block(uint8_t *b){
  uint32_t l=((uint32_t)b[0]<<24)|((uint32_t)b[1]<<16)|((uint32_t)b[2]<<8)|b[3];
  uint32_t r=((uint32_t)b[4]<<24)|((uint32_t)b[5]<<16)|((uint32_t)b[6]<<8)|b[7];
  uint32_t undoL=r^P[16]; r=l^P[17]; l=undoL;
  for(int k=7;k>=0;k--){ uint32_t a=l^F(r); uint32_t bb=r^P[2*k+1]; r=bb^F(a); l=a^P[2*k]; }
  b[0]=l>>24;b[1]=l>>16;b[2]=l>>8;b[3]=l; b[4]=r>>24;b[5]=r>>16;b[6]=r>>8;b[7]=r;
}
__attribute__((export_name("bf_init"))) void bf_init(const uint8_t *key, int keylen){
  for(int i=0;i<18;i++) P[i]=ORIG_P[i];
  for(int i=0;i<1024;i++) S[i]=ORIG_S[i];
  int j=0;
  for(int i=0;i<18;i++){ uint32_t word=0; for(int k=0;k<4;k++){ word=(word<<8)|key[j]; j=(j+1)%%keylen; } P[i]^=word; }
  uint32_t l=0,r=0;
  for(int i=0;i<18;i+=2){ enc(&l,&r); P[i]=l; P[i+1]=r; }
  for(int i=0;i<1024;i+=2){ enc(&l,&r); S[i]=l; S[i+1]=r; }
}
__attribute__((export_name("bf_decrypt_cbc"))) void bf_decrypt_cbc(uint8_t *buf, int len){
  uint8_t prev[8]; for(int i=0;i<8;i++) prev[i]=(uint8_t)i;
  for(int off=0;off<len;off+=8){
    uint8_t cur[8]; for(int i=0;i<8;i++) cur[i]=buf[off+i];
    dec_block(buf+off);
    for(int i=0;i<8;i++) buf[off+i]^=prev[i];
    for(int i=0;i<8;i++) prev[i]=cur[i];
  }
}
"""
out = template % (fmt(p), fmt(s))
dest = Path(__file__).parent.parent / "src" / "crypto" / "blowfish.c"
dest.write_text(out)
print("written", dest, len(out))
