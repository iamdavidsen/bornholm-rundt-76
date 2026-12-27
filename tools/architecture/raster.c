// Orthographic bake helper for the local Blender capture. Hidden pieces are
// tested against real elevations and slopes, without a display or renderer.
#include <math.h>
#include <stdlib.h>

typedef struct Vec { float x,y,z; } Vec;
static inline float dot(Vec a, Vec b) { return a.x*b.x+a.y*b.y+a.z*b.z; }
static inline Vec map(Vec p,const Vec *f) {
    return (Vec){dot(p,f[0])+f[3].x,dot(p,f[1])+f[3].y,dot(p,f[2])+f[3].z};
}
static inline float cross(float a,float b,float c,float d){return a*d-b*c;}

void project(int n,const Vec* source,const Vec* frame,int w,int h,
                         int *ids,float *depth,float *uv) {
    for(int k=0;k<w*h;k++){depth[k]=-1.e8f;ids[k]=-1;}
    for(int t=0;t<n;++t) {
        Vec a=map(source[3*t],frame),b=map(source[3*t+1],frame),c=map(source[3*t+2],frame);
        int xl=fmaxf(0,ceilf(fminf(a.x,fminf(b.x,c.x))));
        int xr=fminf(w-1,floorf(fmaxf(a.x,fmaxf(b.x,c.x))));
        int yt=fmaxf(0,ceilf(fminf(a.y,fminf(b.y,c.y))));
        int yb=fminf(h-1,floorf(fmaxf(a.y,fmaxf(b.y,c.y))));
        if(xl>xr||yt>yb)continue;
        float xx=b.x-a.x,xy=b.y-a.y,yx=c.x-a.x,yy=c.y-a.y;
        float det=cross(xx,xy,yx,yy);
        if(fabsf(det)<.00001f)continue;
        float inv=1.f/det;
        for(int y=yt;y<=yb;++y)for(int x=xl;x<=xr;++x) {
            float u=cross(x-a.x,y-a.y,yx,yy)*inv;
            if(u<-.00001f||u>1.00001f)continue;
            float v=cross(xx,xy,x-a.x,y-a.y)*inv;
            if(v<-.00001f||u+v>1.00001f)continue;
            float z=a.z+u*(b.z-a.z)+v*(c.z-a.z);
            int k=y*w+x;
            if(z<depth[k])continue;
            depth[k]=z;
            ids[k]=t;
            if(uv){uv[2*k]=u;uv[2*k+1]=v;}
        }
    }
}

void visible(int n,const Vec* p,int views,const Vec* axes,int width,int height,int *seen) {
    float *depth=malloc(sizeof(float)*width*height);
    int *ids=malloc(sizeof(int)*width*height);
    if(!depth||!ids){free(depth);free(ids);return;}
    for(int j=0;j<views;j++) {
        const Vec *frame=axes+4*j;
        project(n,p,frame,width,height,ids,depth,NULL);
        for(int i=0;i<width*height;i++)if(ids[i]>=0)seen[ids[i]]++;
    }
    free(depth);
    free(ids);
}

