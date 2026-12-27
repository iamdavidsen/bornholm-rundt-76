from atlas import *
def detail(view='./'):
    coast,main,towns,roads,locs=geolayers()
    for name in ['svaneke','aarsdale','hammershus','vang','roenne','gudhjem_town','dueodde','osterlars','Sandvig','Hasle','Nexø','Listed','Tejn','Boderne']:
        u,v=(locs|towns)[name]
        x,z=np.round([u/100,v/100])*100-300
        g=1.5
        d=round(600*g)
        a=np.full((d,d,3),[51,94,125],np.uint8)
        def poly(q):return np.round((np.array(q)-[x,z])*g).astype(np.int32)
        cv2.fillPoly(a,[poly(coast.exterior.coords)],(169,175,145))
        for p,k,n in roads:
            q=poly(p)
            if np.all(q.max(0)>0) and np.all(q.min(0)<d):
                maj=k in ['primary','secondary','tertiary','unclassified']
                cv2.polylines(a,[q],False,(240,219,152) if maj else (135,134,119),3 if maj else 1,cv2.LINE_AA)
        cv2.polylines(a,[poly(main)],False,(247,53,64),3,cv2.LINE_AA)
        for t,(a1,a2) in (locs|towns).items():
            cv2.circle(a,poly([a1,a2]),6,(255,255,255),-1)
        im=Image.fromarray(a)
        draw=ImageDraw.Draw(im,'RGBA')
        font=ImageFont.truetype('/usr/share/fonts/julietaula-montserrat-fonts/Montserrat-Bold.otf',15)
        for j in range(0,d,75):
            draw.line((0,j,d,j),(0,0,0,85),width=1)
            draw.line((j,0,j,d),(0,0,0,85),width=1)
            if j%150==0:
                for k in (0,450):
                    draw.text((j+3,k+3),str(int(x+j/g)),font=font,fill='#ffdc55',stroke_width=1,stroke_fill='#1a2028')
                    draw.text((k+3,j+20),str(int(z+j/g)),font=font,fill='white',stroke_width=1,stroke_fill='#1a2028')
        im.save(ART/f'site-{name}.png')
if __name__=='__main__':detail()
