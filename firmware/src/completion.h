// Pulse Large. Render just the check and the status line, leaving the title still.
constexpr unsigned Lead=400, Beat=880, Finish=Lead+3*Beat;
uint32_t doneSince=0,doneLast=0;
bool playing=false,dimmed=false;
unsigned flashes=0,doneFrames=0;
// Keep a rotating group of completed sessions from replaying the cue.
bool seenCompletion(){
    static struct Event {unsigned marker;uint32_t start;} recent[8]={};
    static unsigned cursor=0;
    if(!taskMarker)return false;
    for(auto &e:recent)if(e.marker==taskMarker && e.start==sessionStart)return true;
    recent[cursor++%8]={taskMarker,sessionStart};
    return false;
}
float smooth(float t){
    t=std::clamp(t,0.f,1.f);
    return t*t*(3.f-2.f*t);
}
void badge(unsigned ms){
    const uint16_t bg=signColor();
    const float rise=smooth((float(ms)-40)/200);
    const float r=15.5f*rise-1.5f*smooth((float(ms)-240)/160);
    const float path=smooth((float(ms)-120)/280);
    const float reach=-7.8f+15.6f*path;
    lcd.startWrite();lcd.setAddrWindow(130,51,37,37);
    for(int y=-18;y<=18;y++){
        std::fill_n(pixels,37,bg);
        if(y+69<78){
            auto src=logos[brand()]+(y+55)*64+42;
#ifdef ARDUINO
            memcpy_P(pixels,src,44);
#else
            std::copy_n(src,22,pixels);
#endif
            for(int i=0;i<22;i++)if(pixels[i]==0xf81f)pixels[i]=bg;
        }
        for(int x=-18;x<=18;x++){
            float dist=sqrtf(x*x+y*y);
            if(r<=0 || dist>r+2.5f)continue;
            uint16_t &p=pixels[x+18];
            p=screen::blend(p,bg,int(256*std::clamp(r+2.5f-dist,0.f,1.f)));
            float coverage=std::clamp(r+.5f-dist,0.f,1.f);
            if(coverage>0 && path>0){
                float nearest=1000;
                for(int seg=0;seg<2;seg++){
                    float x0=seg?-2.4f:-7.8f,y0=seg?4.7f:-.7f;
                    if(reach<x0)continue;
                    float length=std::min(reach,seg?7.8f:-2.4f)-x0;
                    float dx=x-x0,dy=(y-y0)*(seg?-1.f:1.f);
                    float t=std::clamp((dx+dy)*.5f,0.f,length);
                    nearest=std::min(nearest,(dx-t)*(dx-t)+(dy-t)*(dy-t));
                }
                coverage*=std::clamp(sqrtf(nearest)-1.35f,0.f,1.f);
            }
            p=screen::blend(p,0xffff,int(256*coverage));
        }
        lcd.pushPixels(pixels,37);
    }
    lcd.endWrite();
}
void doneFrame(unsigned ms){
    if(ms<=Lead || doneLast-doneSince<Lead)badge(std::min(ms,Lead));
    const uint16_t bg=signColor();
    const unsigned t=(ms>=Lead && ms<Finish)?(ms-Lead)%Beat:0;
    // A short, gentle dim, then a slower return to white. The type never disappears.
    float dip=smooth(t/320.f)*(1.f-smooth((float(t)-320)/440.f));
    uint16_t ramp[4];
    for(int i=0;i<4;i++)ramp[i]=screen::blend(bg,0xffff,int((256-158*dip)*i/3));
    lcd.startWrite();lcd.setAddrWindow(48,90,144,48);
    for(int y=0;y<48;y++){
        auto row=signWords[5]+y*36;
        for(int i=0;i<36;i++){
#ifdef ARDUINO
            unsigned packed=pgm_read_byte(row+i);
#else
            unsigned packed=row[i];
#endif
            for(int k=0;k<4;k++)pixels[i*4+k]=ramp[(packed>>(6-2*k))&3];
        }
        lcd.pushPixels(pixels,144);
    }
    lcd.endWrite();
    ++doneFrames;
    if(dip>.65f)dimmed=true;
    if(dimmed && dip<.12f){++flashes;dimmed=false;}
    playing=ms<Finish;
}
