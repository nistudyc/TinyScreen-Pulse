// A fixed status band, two lines of conversation text, then the project.
// Idle pages retain the original Pulse Large renderer.
#include "app_logos.h"
#include "sign_font.h"
namespace largePulse {
using screen::Face;
using pulse::White;
constexpr uint16_t gray=0xb5b8,rule=0x2946;
void text(const char *value,int x,int cy,int w,uint16_t ink=White,int align=0,Face face=Face::Label){
    screen::largeText(lcd,pixels,value,x,cy,w,ink,align,face);
}
void divider(int y){lcd.drawFastHLine(14,y,212,rule);}
int brand(){return view.dsh?2:view.anti?1:0;}
bool hasProject(){return job!=0 && job!=5 && *projectLabel && strcmp(projectLabel,"未归档");}
uint16_t lineColor(){
    if(job==6)return pulse::color(0xff4e45);
    if(job && job<5)return pulse::color(0xffcd00);
    return pulse::color(view.dsh?0xb091ff:view.anti?0x23ddb2:0x3399ff);
}
uint16_t signColor(){
    if(job==6)return pulse::color(0xd32228);
    if(job && job<5)return pulse::color(0xffcd00);
    return pulse::color(brand()?brandColors[brand()]:0x0055ff);
}
#include "completion.h"
#include "world_clock.h"
int bannerHeight(){return job==5?240:job==0?70:76;}
void banner(){
    const int height=bannerHeight(),logoTop=job==5?14:(height-64)/2,wordTop=job==5?90:(height-48)/2;
    const int logoX=job==5?88:10,wordX=job==5?48:84;
    const uint16_t bg=signColor(),fg=job && job<5?0x0842:0xffff;
    uint16_t ramp[4];
    for(int i=0;i<4;i++)ramp[i]=screen::blend(bg,fg,(i*256+1)/3);
    lcd.startWrite();lcd.setAddrWindow(0,0,240,height);
    for(int y=0;y<height;y++){
        std::fill_n(pixels,240,bg);
        if(y>=logoTop && y<logoTop+64){
            auto src=logos[brand()]+(y-logoTop)*64;
#ifdef ARDUINO
            memcpy_P(pixels+logoX,src,128);
#else
            std::copy_n(src,64,pixels+logoX);
#endif
            for(int x=logoX;x<logoX+64;x++)if(pixels[x]==0xf81f)pixels[x]=bg;
        }
        if(job!=5 && y>=wordTop && y<wordTop+48){
            auto row=signWords[job]+(y-wordTop)*36;
            for(int i=0;i<36;i++){
#ifdef ARDUINO
                unsigned packed=pgm_read_byte(row+i);
#else
                unsigned packed=row[i];
#endif
                for(int k=0;k<4;k++)pixels[wordX+i*4+k]=ramp[(packed>>(6-2*k))&3];
            }
        }
        lcd.pushPixels(pixels,240);
    }
    lcd.endWrite();
}
// Station marks are the actual same-priority sessions, in rotation order.
unsigned current=1,total=1;
void position(){
    if(job==0 || job==5)return;
    constexpr int top=164;
    const auto route=lineColor();
    const int n=std::min(11,int(total));
    const int slot=total<2?0:int((current-1)*(n-1)/(total-1));
    lcd.startWrite();lcd.setAddrWindow(0,top,240,19);
    for(int y=-9;y<=9;y++){
        std::fill_n(pixels,240,abs(y)<=2?route:0);
        for(int i=0;i<n;i++){
            int cx=n>1?20+200*i/(n-1):20;
            int r=i==slot?9:5;
            for(int x=-r;x<=r;x++){
                const int d=x*x+y*y;
                if(d<=r*r)pixels[cx+x]=(d<=(r-3)*(r-3))?(i==slot?0xffff:0):route;
            }
        }
        lcd.pushPixels(pixels,240);
    }
    lcd.endWrite();
}
void project(){
    if(!hasProject())return;
    view.setTask(projectLabel);
    const int src=std::min(view.width*2,720);
    const int width=std::min(216,src*3/4);
    if(!width)return;
    lcd.startWrite();lcd.setAddrWindow(12,140,width,24);
    for(int y=0;y<24;y++){
        view.labelRow(pixels+240,y*4/3,src,0xbdf7,0,2);
        for(int x=0;x<width;x++){
            int lo=x*src/width,hi=(x+1)*src/width-1;
            pixels[x]=screen::blend(pixels[240+lo],pixels[240+hi],128);
        }
        lcd.pushPixels(pixels,width);
    }
    lcd.endWrite();
}
int lastPage=-1;
bool scrolling=false;
void conversation(uint32_t now){
    constexpr int span=216;
    // Break at glyph boundaries, keeping short Latin words intact.
    int starts[16]={},ends[16]={},lines=0;
    for(int first=0;first<view.length && lines<16;){
        int last=first+1;
        const int start=view.task[first].x;
        while(last<view.length){
            int next=last+1==view.length?view.width:view.task[last+1].x;
            if(next-start>span/2)break;
            ++last;
        }
        auto latinWord=[](int i){int c=view.task[i].index;return (c>='a'&&c<='z')||(c>='A'&&c<='Z')||(c>='0'&&c<='9');};
        if(last<view.length && latinWord(last) && latinWord(last-1)){
            int boundary=last;
            while(boundary>first && latinWord(boundary-1))boundary--;
            if(boundary>first && view.task[boundary].x-start>50)last=boundary;
        }
        starts[lines]=start;
        ends[lines++]=last==view.length?view.width:view.task[last].x;
        first=last;
        while(first<view.length && view.task[first].index==' ')first++;
    }
    if((job==0 || job==5) && lines==2){
        int best=10000;
        for(int split=1;split<view.length;split++){
            if(view.task[split].index==' ')continue;
            int end=split;
            while(end>0 && view.task[end-1].index==' ')--end;
            const int left=view.task[end].x,right=view.width-view.task[split].x;
            if(!left || std::max(left,right)>span/2)continue;
            if(end==split && view.task[split-1].index<128 && view.task[split].index<128)continue;
            const int score=abs(left-right)-(end<split?10:0);
            if(score<best){
                best=score;
                ends[0]=left;
                starts[1]=view.task[split].x;
            }
        }
    }
    int pages=std::max(1,(lines+1)/2);
    int page=((player.first?0:now-player.started)/std::min(2500,5150/pages))%pages;
    scrolling=pages>1;
    if(page==lastPage)return;
    lastPage=page;
    const int top=job==5?144:bannerHeight();
    const int height=(job==5?228:job==0?180:hasProject()?140:164)-top;
    const uint16_t bg=job==5?signColor():0;
    int y0=(height-(page*2+1<lines?64:32))/2;
    lcd.startWrite();lcd.setAddrWindow(12,top,span,height);
    for(int row=0;row<height;row++){
        int i=page*2+(row>=y0+32),y=row-y0-(i%2)*32;
        int w=(y>=0 && y<32 && i<lines)?std::min(span,2*(ends[i]-starts[i])):0;
        std::fill_n(pixels,span,bg);
        if(w)view.labelRow(pixels+((job==0 || job==5)?(span-w)/2:0),y,w,0xffff,bg,2,starts[i]*2);
        lcd.pushPixels(pixels,span);
    }
    lcd.endWrite();
}
void animate(uint32_t now){
    if(playing && job==5 && now-doneLast>=40){
        doneFrame(now-doneSince);
        doneLast=now;
    }
    if(scrolling && now-waveAt>=80){waveAt=now;conversation(now);}
}
// largeText owns its glyph buffer, leaving the paginated title intact.
unsigned stripMask=0;
bool measured(const char *v){return *v && strcmp(v,"--") && strcmp(v,"—");}
void strip(const Usage *old=nullptr){
    if(job==5){stripMask=0;return;}
    const uint16_t caption=0xbdf7;
    if(!old){
        lcd.drawFastVLine(80,188,44,rule);
        lcd.drawFastVLine(159,188,44,rule);
        text("tok/s",4,197,72,caption,1);
        text("缓存",84,197,72,caption,1);
    }
    if(!old || strcmp(usage.label,old->label)){
        const char *label=strstr(usage.label,"5h")?"5h 剩余":strstr(usage.label,"本周")?"本周剩余":"剩余额度";
        text(label,163,197,74,caption,1);
    }
    if(!old || strcmp(usage.speed,old->speed))
        text(measured(usage.speed)?usage.speed:"—",4,222,72,0xffff,1,Face::Metric);
    if(!old || strcmp(usage.cache,old->cache))
        text(measured(usage.cache)?usage.cache:"—",84,222,72,0xffff,1,Face::Metric);
    if(!old || strcmp(usage.pct,old->pct) || usage.color!=old->color)
        text(measured(usage.pct)?usage.pct:"—",163,222,74,usage.color,1,Face::Metric);
    stripMask=(measured(usage.speed)?1:0)|(measured(usage.cache)?2:0)|(measured(usage.pct)?4:0);
}
void page(uint32_t now){
    const auto &s=player.sample;
    const auto &p=pages[pageIndex];
    auto ink=s.ink;
    playing=false;
    worldRows=0;
    scrolling=false;
    if(s.mode==pulse::Quiet)return;
    if(view.state!=screen::Idle){
        banner();
        if(job==5){
            doneSince=doneLast=player.first?now:player.started;
            flashes=doneFrames=0;dimmed=false;
            doneFrame(seenCompletion()?Finish:now-doneSince);
            doneLast=now;
        }
        position();
        project();
        strip();
        view.setTask(*taskLabel?taskLabel:view.dsh?"DSH":view.anti?"Antigravity":"Codex");
        lastPage=-1;
        conversation(now);
        return;
    }
    if(s.mode==pulse::Clock){
        if(s.branded){worldClock();return;}
        text(p.heading,37,22,124);
        text(weekday,167,22,60,ink,2);
        bigTime();
        text(dateText,14,207,115,White,0,Face::Metric);
        return;
    }
    if(s.mode==pulse::Weather){
        // City names outside the fixed UI vocabulary use the full CJK font.
        view.setTask(p.detail,true,true);
        bool known=true;
        for(int i=0;i<view.length;i++)if(view.task[i].index=='?')known=false;
        if(!known)label(p.detail,37,6,126,White,0,2);
        else text(view.width>48?p.detail:p.heading,37,22,126);
    }else text(p.heading,37,22,126);
    headerTime();divider(191);
    if(s.mode==pulse::Network){
        for(int i=0;i<2;i++){
            int y=64+i*51,dir=i?-1:1;
            uint16_t color=i?gray:ink;
            text(i?"上传":"下载",167,y-11,60,color,2);
            text(i?p.right:p.left,167,y+11,60,color,2);
            lcd.fillRect(22,y-11,3,23,color);
            for(int j=0;j<10;j++){
                lcd.drawFastHLine(21-j,y+dir*(10-j),5,color);
                lcd.drawFastHLine(21+j,y+dir*(10-j),5,color);
            }
        }
        text("下载趋势",14,215,125);
        text(p.caption,149,215,78,ink,2);
    }else if(s.mode==pulse::Weather){
        char temp[8];snprintf(temp,sizeof temp,"%d",p.degrees);
        int width=std::min(83,int(strlen(temp))*42);
        text(temp,13,92,width,White,0,Face::Hero);
        for(int y=-8;y<=8;y++){
            int outer=int(sqrtf(72-y*y)),inner=abs(y)>4?0:int(sqrtf(24-y*y))+1;
            lcd.drawFastHLine(23+width-outer,76+y,outer-inner+1,White);
            lcd.drawFastHLine(23+width+inner,76+y,outer-inner+1,White);
        }
        text(p.caption,13,163,90);
        text(p.right,105,163,122,gray,2);
        text(p.left,13,215,143);
        text(dateText,157,215,70,ink,2);
    }else{
        text(p.caption,71,155,98,ink,1);
        int w=strchr(p.right,'%')?140:88;
        text(p.left,13,215,w,White);
        text(p.right,16+w,215,211-w,ink,2);
    }
}
}
