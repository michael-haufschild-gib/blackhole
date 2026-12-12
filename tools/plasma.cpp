// Build with C++17 and libwebp (brew install webp on macOS).
// c++ -O3 -std=c++17 -I/opt/homebrew/include tools/plasma.cpp -L/opt/homebrew/lib -lwebp -pthread -o /tmp/plasma
// /tmp/plasma public/plasma.webp
//
// Periodic, scalar density texture. X runs along an orbit, Y across it.
// The generator advects emissive material through a cascade of eddies.
// Differential rotation and time-dependent lighting happen in the shader.
#include <webp/encode.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <thread>
#include <vector>

namespace {
constexpr int width=4096, height=2048;
struct V {
    float x,y;
    V operator+(V b) const { return {x+b.x,y+b.y}; }
    V operator*(V b) const { return {x*b.x,y*b.y}; }
    V operator*(float s) const { return {x*s,y*s}; }
};
float dot(V a,V b){ return a.x*b.x+a.y*b.y; }
float mix(float a,float b,float k){ return a+(b-a)*k; }
float sq(float x){ return x*x; }

V dirs[256];
V gradient(int x,int y,int nx,int ny,unsigned seed){
    x=(x%nx+nx)%nx;
    y=(y%ny+ny)%ny;
    unsigned h=x*0xbf9847b3u+y*0x39ef2153u+seed*0x6fa238bdu;
    h=(h^(h>>16))*0x7feb352du;
    h=(h^(h>>15))*0x846ca68bu;
    return dirs[h>>24];
}
float fade(float x){ return x*x*x*(x*(x*6-15)+10); }
float slope(float x){ return 30*sq(x*(1-x)); }

struct Potential {
    float value;
    V curl;
};
Potential noise(V p,int nx,int ny,int seed) {
    float u=p.x*nx+.113f*seed,v=p.y*ny+.617f*seed;
    int i=floorf(u),j=floorf(v);
    float x=u-i,y=v-j;
    V a=gradient(i,j,nx,ny,seed),b=gradient(i+1,j,nx,ny,seed);
    V c=gradient(i,j+1,nx,ny,seed),d=gradient(i+1,j+1,nx,ny,seed);
    float s=fade(x),t=fade(y);
    float va=dot(a,{x,y}), vb=dot(b,{x-1,y});
    float vc=dot(c,{x,y-1}), vd=dot(d,{x-1,y-1});
    float top=mix(va,vb,s),bottom=mix(vc,vd,s);
    V g=(a*(1-s)+b*s)*(1-t)+(c*(1-s)+d*s)*t;
    // Rotate analytic gradient 90 degrees in cell coordinates. Each
    // individual flow is divergence free, even for elongated cells.
    V curl={g.y+slope(y)*(bottom-top),-g.x-slope(x)*mix(vb-va,vd-vc,t)};
    return {mix(top,bottom,t),curl};
}
V advect(V p,int nx,int ny,int seed,float amplitude,int steps){
    V step={amplitude/(steps*nx),amplitude/(steps*ny)};
    for(int i=0;i<steps;i++) {
        V half=p+noise(p,nx,ny,seed).curl*step*.5f;
        p=p+noise(half,nx,ny,seed).curl*step;
    }
    return p;
}
float density(V p) {
    // Work backwards along the velocity field from the newest, finest
    // fibrils to the deep channels that carry the whole flow.
    V uv=p;
    float grain=noise(p,1661,997,1).value;
    p=advect(p,606,481,2,.070f,1);
    float flecks=noise(p,442,747,3).value+.64f*grain;
    p=advect(p,198,257,4,.113f,2);
    float threads=noise(p,137,463,5).value+.71f*flecks;
    p=advect(p,78,102,6,.178f,3);
    float knots=noise(p,87,157,7).value;
    float fibers=noise(p,31,161,8).value+.56f*knots+.77f*threads;
    p=advect(p,31,51,9,.27f,4);
    float flare=noise(p,27,73,10).value+.4f*knots;
    float ripples=noise(p,15,88,11).value+fibers*.47f;
    p=advect(p,12,23,12,.19f,3);
    float current=noise(p,7,32,13).value+.57f*flare;
    float tide=noise(p,6,14,14).value;
    float front=expf(-sq(6*(ripples+.52f*current)));
    float smoke=.66f*tide+current+.68f*ripples+.51f*fibers+.32f*front+.22f*flecks;

    // A second, more laminar layer. Vary effective advection time across
    // the flow so long strands get pulled into localized rolls and billows.
    float storm=fade(std::clamp(.22f+1.29f*noise(uv,13,16,25).value,0.f,1.f));
    p=advect(uv+V{knots/1500,threads/1750},8,19,15,.133f+.145f*storm,5);
    float river=noise(p,3,14,16).value+noise(p,5,43,17).value*.8f;
    p=advect(p,27,52,18,.126f+.204f*storm,6);
    float crest=noise(p,13,113,19).value;
    p=advect(p,63,138,20,.119f+.122f*storm,4);
    float stream=noise(p,28,295,21).value;
    p=advect(p,199,357,22,.095f+.035f*storm,2);
    float streak=noise(p,67,666,23).value+.58f*noise(p,147,1051,24).value;
    float filament=expf(-sq(8*(crest+.24f*stream+.13f*streak)));
    float layer=1.35f*river+.73f*crest+.45f*stream+.4f*streak+.37f*filament;
    return .68f*smoke+layer+storm*(.12f+.33f*filament+.18f*streak);
}
std::vector<float> field(width*height);
void render(int start,int step) {
    for(int y=start;y<height;y+=step) {
        for(int x=0;x<width;x++) {
            // Average over each texel where narrow strands fold back.
            float value=0;
            for(float dy : {.25f,.75f}) for(float dx : {.25f,.75f})
                value+=density({(x+dx)/width,(y+dy)/height});
            field[y*width+x]=value*.25f;
        }
    }
}
} // namespace

int main(int argc,char** argv) {
    if(argc!=2) { fprintf(stderr,"Usage: plasma OUTPUT.webp\n"); return 1; }
    for(int i=0;i<256;i++) {
        float theta=i*6.28318530718f/256;
        dirs[i]={cosf(theta),sinf(theta)};
    }
    int threads=std::max(1u,std::thread::hardware_concurrency());
    std::vector<std::thread> workers;
    for(int i=0;i<threads;i++) workers.emplace_back(render,i,threads);
    for(auto& w:workers) w.join();
    double sum=0,sum2=0;
    for(float v:field) { sum+=v; sum2+=v*v; }
    float mean=sum/field.size();
    float deviation=sqrt(sum2/field.size()-mean*mean);
    std::vector<unsigned char> rgb;
    rgb.reserve(field.size()*3);
    for(float v:field) {
        float level=.5f+.53f*tanhf(.434f*(v-mean)/deviation);
        uint8_t c=std::clamp(level*255+.5f,0.f,255.f);
        rgb.insert(rgb.end(),3,c);
    }
    uint8_t* out=nullptr;
    size_t size=WebPEncodeRGB(rgb.data(),width,height,width*3,91,&out);
    FILE* file=fopen(argv[1],"wb");
    if(!size || !file || fwrite(out,1,size,file)!=size) return 1;
    WebPFree(out);
    return fclose(file);
}
