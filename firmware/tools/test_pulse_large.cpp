// Host regression test with the same RGB565 strip renderer as the device.
#ifdef NDEBUG
#undef NDEBUG
#endif
#include "preview_panel.h"
#include <fstream>
#include <vector>

int main(){
    std::ifstream font("src/atlas.bin",std::ios::binary);
    std::vector<uint8_t> bytes(std::istreambuf_iterator<char>(font),{});
    assert(!bytes.empty());tinyAtlas=bytes.data();
    JsonDocument data;
    assert(!deserializeJson(data,R"({"state":"working","theme":"pulseLarge","agent":"antigravity","elapsed":83,"stats":{"speed":"≈22.2","input":"32.5K","total":"1.84K","cache":"80%"},"limit":{"label":"Codex 5h 剩余","pct":68}})"));
    online=true;
    auto receive=[&](bool transition){
        assert(acceptStatus(data.as<JsonObjectConst>(),"test"));
        assert(fade.pending()==transition);
        if(transition)for(int j=0;j<2;j++){
            ms+=200;fade.tick(ms,backlight,drawPage,millis);
        }
        assert(!fade.active() && !lcd.left);
    };
    data["title"]="解决屏幕显示颜色错误并让任务标题分页显示的测试";
    data["project"]="测试项目";
    receive(true);
    assert(theme==PulseLarge && player.sample.branded && largePulse::scrolling);
    std::vector<uint16_t> frame(lcd.data,lcd.data+240*240);
    // Changing elapsed time and token counters cannot overpaint the signage.
    data["stats"]["speed"]="1234";data["elapsed"]=122;
    receive(false);
    ms+=1000;animate(ms);
    assert(std::equal(frame.begin(),frame.begin()+183*240,lcd.data));
    assert(!std::equal(frame.begin()+183*240,frame.end(),lcd.data+183*240));
    assert(largePulse::stripMask==7);
    std::copy_n(lcd.data,240*240,frame.begin());
    ms+=1700;animate(ms);
    assert(std::equal(frame.begin(),frame.begin()+70*240,lcd.data));
    assert(!std::equal(frame.begin()+70*240,frame.begin()+180*240,lcd.data+76*240));
    assert(std::equal(frame.begin()+180*240,frame.end(),lcd.data+180*240));
    data.remove("limit");data.remove("stats");receive(false);
    assert(largePulse::stripMask==0);
    data["stats"]["cache"]="0%";data["stats"]["speed"]="≈0.0";
    data["limit"]["pct"]=0;data["limit"]["label"]="本周剩余";
    receive(false);assert(largePulse::stripMask==7);
    std::copy_n(lcd.data,240*240,frame.begin());
    largePulse::strip();assert(std::equal(frame.begin(),frame.end(),lcd.data));
    data["title"]="任务标题";data["count"]=3;data["index"]=1;
    receive(true);
    assert(!largePulse::scrolling && lcd.data[173*240+20]==0);
    data["index"]=2;receive(false);
    assert(lcd.data[173*240+120]==0 && lcd.data[173*240+20]==0);
    for(const char *id:{"codex","antigravity","dsh"}){
        data["agent"]=id;
        for(const char *state:{"your_turn","error","working"}){
            data["state"]=state;data["reason"]="done";
            receive(true);
            assert(lcd.data[0]==largePulse::signColor());
            std::copy_n(lcd.data,240*240,frame.begin());
            for(int n=0;n<85;n++){ms+=40;animate(ms);}
            if(view.state!=screen::Done){
                int h=view.state==screen::Working?70:76;
                assert(lcd.data[(h-1)*240]==largePulse::signColor() && lcd.data[h*240]==0);
                assert(std::equal(frame.begin(),frame.end(),lcd.data));
            }else{
                assert(largePulse::flashes==3 && !largePulse::playing && largePulse::doneFrames>=70);
                assert(std::equal(frame.begin()+144*240,frame.end(),lcd.data+144*240));
                if(!view.anti&&!view.dsh)assert(lcd.data[0]==pulse::color(0x0055ff));
                data["reason"]="approval";receive(true);
                assert(lcd.data[0]==pulse::color(0xffcd00));
            }
        }
    }
    data["project"]="未归档";receive(true);
    assert(!largePulse::hasProject() && lcd.data[173*240+120]==0);
    assert(!deserializeJson(data,R"({"state":"idle","theme":"pulseLarge","pages":[{"id":"clock"}],"world":[1234,1714,1894,2254]})"));
    receive(true);
    assert(largePulse::worldRows==4);
    std::copy_n(lcd.data,240*240,frame.begin());
    ms+=1700;animate(ms);receive(false);
    assert(std::equal(frame.begin(),frame.end(),lcd.data));
    data["world"][1]=1715; receive(true);
    assert(!std::equal(frame.begin(),frame.end(),lcd.data));
    assert(!deserializeJson(data,R"({"state":"your_turn","theme":"pulseLarge","agent":"codex","reason":"done","marker":151,"startedAt":9999})"));
    receive(true);
    for(int n=0;n<85;n++){ms+=40;animate(ms);}
    assert(largePulse::flashes==3);
    data["marker"]=154;receive(true);
    data["marker"]=151;receive(true);
    assert(!largePulse::playing);
    assert(!deserializeJson(data,R"({"state":"idle","theme":"pulseLarge","pages":[{"id":"clock","seconds":2},{"id":"network","seconds":2},{"id":"codex","pct":100,"seconds":2},{"id":"weather","temp":-12,"seconds":2},{"id":"quiet"}]})"));
    localClock.sync("09:41",59,ms);
    receive(true);
    assert(!player.sample.stacked);
    for(int j=0;j<95;j++){ms+=100;animate(ms);fade.tick(ms,backlight,drawPage,millis);}
    assert(player.sample.mode==pulse::Quiet);
    for(auto pixel:lcd.data)assert(pixel==0);
    data["theme"]="pulse";receive(true);
    assert(!theme && !player.sample.large);

    // Build the clearance mask from the actual antialiased tick spans.
    // A stale erase rectangle can cut a tick even if no digit touches it.
    static Panel dial;
    std::vector<bool> nearTick(240*240),tick(240*240);
    for(int i=0;i<60;i++)player.mark(dial,i,pulse::White);
    for(int y=0;y<240;y++)for(int x=0;x<240;x++)if(dial.data[y*240+x]){
        tick[y*240+x]=true;
        for(int j=-6;j<=6;j++)for(int k=-6;k<=6;k++)
            if(j*j+k*k<=36)nearTick[(y+j)*240+x+k]=true;
    }
    for(const char *id:{"codex","agy"}){
        assert(!deserializeJson(data,R"({"state":"idle","theme":"pulseLarge","pages":[{"label":"WEEK","pct":100}]})"));
        data["pages"][0]["id"]=id;
        receive(true);
        ms+=1000;
        for(int pct=0;pct<=101;pct++){
            auto s=player.sample;
            s.pct=pct==101?9:pct; // Also exercise a live 100% -> 9% update.
            player.update(s,ms,false);
            pulseDraw(ms);
            assert(player.shown==s.pct);
            for(int i=0;i<60;i++)
                player.mark(dial,i,i<(s.pct*60+50)/100?s.ink:pulse::Dim);
            int digits=0;
            for(int y=0;y<240;y++)for(int x=0;x<240;x++){
                int at=y*240+x;
                if(tick[at])assert(lcd.data[at]==dial.data[at]);
                if(y>=90 && y<142 && lcd.data[at]==pulse::White){
                    assert(!nearTick[at]);
                    ++digits;
                }
            }
            assert(digits>0);
        }
    }
}
