#include "settings_preview.cpp"
#include <fstream>
#include <vector>
#include <cstdio>
int main(int argc,char** argv){
    if(argc!=3)return 1;
    std::ifstream font(argv[1],std::ios::binary);
    std::vector<uint8_t> bytes(std::istreambuf_iterator<char>(font),{});
    if(bytes.empty())return 2;
    tinyAtlas=bytes.data();
    auto len=fread(packet,1,sizeof packet,stdin);
    const auto frame=snapshot(len,atoi(argv[2]));
    if(!frame)return 3;
    return fwrite(frame,2,240*240,stdout)==240*240?0:4;
}
