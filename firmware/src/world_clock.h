void city(int i,int day){
    const int y=30+i*60;
    const char *names[]={"洛杉矶","伦敦","肯尼亚","东京"};
    constexpr unsigned inks[]={0x479bff,0xb093ff,0x2ed4b5,0xff775b};
    lcd.fillRect(0,y-30,240,60,0);
    if(i)lcd.drawFastHLine(10,y-30,220,pulse::color(0x272e36));
    lcd.fillRect(7,y-14,4,28,pulse::color(inks[i]));
    label(names[i],19,y-(day?25:16),80,0xffff,0,2);
    if(day){
        view.setTask(day<0?"昨天":"明天");
        lcd.startWrite();lcd.setAddrWindow(19,y+2,36,24);
        for(int r=0;r<24;r++){
            view.labelRow(pixels+60,r*4/3,48,pulse::color(day<0?0xffc34f:0x58efcc),0,2);
            for(int j=0;j<36;j++)pixels[j]=screen::blend(pixels[60+j*4/3],pixels[61+j*4/3],(j%3)*85);
            lcd.pushPixels(pixels,36);
        }
        lcd.endWrite();
    }
    for(int d:{-6,6})lcd.fillRect(159,y+d-2,5,5,0xffff);
}
void worldDigit(int n,int pos,int y){
    const char s[]={char('0'+n),0};
    text(s,97+pos*29+(pos>=2?14:0),y,29,0xffff,1,Face::Rate);
}

// Minutes since the start of yesterday in Foshan. The Mac applies IANA time zones.
uint16_t readings[4]={};
unsigned worldRows=0;
void worldClock(){
    for(int i=0;i<4;i++){
        int m=readings[i];
        city(i,m/1440-1);
        int hour=m%1440/60,minute=m%60;
        worldDigit(hour/10,0,30+i*60);worldDigit(hour%10,1,30+i*60);
        worldDigit(minute/10,2,30+i*60);worldDigit(minute%10,3,30+i*60);
    }
    worldRows=4;
}
