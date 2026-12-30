"""Compile the seven fixed status labels to 2-bit glyphs for the ESP8266."""
from pathlib import Path
from PIL import ImageFont
font = ImageFont.truetype('/System/Library/Fonts/Hiragino Sans GB.ttc',46,index=2)
out = Path(__file__).resolve().parents[1]/'src/sign_font.h'
with out.open('w') as f:
    f.write('#pragma once\nstatic const uint8_t signWords[7][48*36] LOGO_MEM={\n')
    for label in ('运行中','待审核','待回复','待选择','无更新','已完成','出错了'):
        f.write('{ // '+label+'\n')
        mask=font.getmask(label,mode='L')
        w,h=mask.size
        assert w<=144 and h<=48
        data=bytes(mask)
        if label=='运行中':
            # Compress only the vertical axis. Integrate coverage before quantizing.
            height=round(h*11/12)
            def sample(x,y):
                start,end=y*h,(y+1)*h
                coverage=sum(data[j*w+x]*(min(end,(j+1)*height)-max(start,j*height))
                             for j in range(start//height,(end-1)//height+1))
                return (coverage+h//2)//h
            data=bytes(sample(x,y) for y in range(height) for x in range(w))
            h=height
        for y in range(48):
            line=[0]*36
            row=y-(48-h)//2
            if 0<=row<h:
                for i,v in enumerate(data[row*w:(row+1)*w]):
                    x=i+(144-w)//2
                    line[x//4] |= ((v+42)//85)<<(6-2*(x%4))
            f.write(','.join(map(str,line))+',\n')
        f.write('},\n')
    f.write('};\n')
