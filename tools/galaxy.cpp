// Rebuild the sky map with libwebp (brew install webp on macOS).
// c++ -O3 -std=c++17 -I/opt/homebrew/include tools/galaxy.cpp -L/opt/homebrew/lib -lwebp -pthread -o /tmp/galaxy
// /tmp/galaxy public/galaxy.webp
//
// Longitude zero faces -Z. Latitude increases above the equator, towards +Y.
// This map holds extended light. Resolved stars are projected from their
// individual directions in sky.wgsl. Intensities here are artistic, in sRGB.
#include <webp/encode.h>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <random>
#include <thread>
#include <vector>

namespace {
constexpr int width=8192, height=width/2;
constexpr float pi=3.141592653589793f, angle=2*pi/width;
struct V {
    float x,y,z;
    V operator+(V b) const { return {x+b.x,y+b.y,z+b.z}; }
    V operator-(V b) const { return {x-b.x,y-b.y,z-b.z}; }
    V operator*(float k) const { return {x*k,y*k,z*k}; }
    V& operator+=(V b) { return *this=*this+b; }
};
float dot(V a, V b){ return a.x*b.x+a.y*b.y+a.z*b.z; }
float sq(float a){ return a*a; }
float bell(float t){ return expf(-sq(t)); }
float sat(float t){ return std::clamp(t,0.f,1.f); }
V mix(V a,V b,float t){ return a+(b-a)*sat(t); }
std::mt19937 rng(271828);
float rnd(){ return float(rng()>>8)/16777216; }

// Simplex gradient noise with a small shuffled grid cache.
unsigned char perm[512];
const V gradient[]={{1,1,0},{1,-1,0},{-1,1,0},{-1,-1,0},
                    {1,0,1},{1,0,-1},{-1,0,1},{-1,0,-1},
                    {0,1,1},{0,1,-1},{0,-1,1},{0,-1,-1}};
float corner(V p, int i,int j,int k) {
    float t=std::max(0.f,.6f-dot(p,p));
    int id=perm[perm[perm[i&255]+(j&255)]+(k&255)]%12;
    return sq(sq(t))*dot(gradient[id],p);
}
float noise(V p) {
    float s=(p.x+p.y+p.z)*(1.f/3);
    int i=floorf(p.x+s), j=floorf(p.y+s), k=floorf(p.z+s);
    float u=(i+j+k)*(1.f/6);
    V a={p.x-i+u,p.y-j+u,p.z-k+u};
    int x=a.x>=a.y, y=a.y>=a.z, z=a.z>a.x;
    int i1=x&!z, j1=y&!x, k1=z&!y;
    int i2=x|!z, j2=y|!x, k2=z|!y;
    V b=a+V{1.f/6-i1,1.f/6-j1,1.f/6-k1};
    V c=a+V{1.f/3-i2,1.f/3-j2,1.f/3-k2};
    V d=a-V{.5f,.5f,.5f};
    return 32*(corner(a,i,j,k)+corner(b,i+i1,j+j1,k+k1)
             +corner(c,i+i2,j+j2,k+k2)+corner(d,i+1,j+1,k+1));
}
float fractal(V p,int octaves,float persistence) {
    float value=0, weight=1;
    for(int i=0;i<octaves;i++) {
        value+=weight*noise(p);
        p=p*2.027f+V{.512f,2.113f,1.938f};
        weight*=persistence;
    }
    return value;
}

struct Sky {
    V color;
    float stellar;
};
Sky sky(V d) {
    // Work in the tilted galactic plane. Warp two separate layers of material
    // with smaller-scale turbulence so foreground absorption can cross the
    // more distant arms.
    float lat=d.y*.848f-d.x*.53f;
    V q={d.x*.848f+d.y*.53f,lat,d.z};
    float w=fractal(q*3.5f,6,.55f);
    float v=fractal(q*6.f+V{33,4,0},6,.62f);
    float slide=lat-.081f-.039f*w;
    V r=q+V{v*.033f,.024f*w,.027f*v};
    float vein=fractal(V{r.x,2*r.y,r.z}*9.f,7,.74f);
    float thin=fractal(V{r.z,3*r.y,r.x}*18.f,6,.71f);
    float core=bell((slide+.02f)/.16f)*bell((1.f+d.z)*1.6f);
    float mist=bell(slide/.41f);
    float bulge=bell(slide/.135f);
    float arm=bell((slide+.019f*v)/.065f);
    float colorShift=fractal(q*3.f+V{.63f,51,9},4,.7f);
    V blue={.50f,.78f,1.03f}, gold={1.0f,.793f,.62f};
    V tint=mix(blue,gold,.36f+.63f*colorShift+.29f*w+.12f*vein);
    float depth=std::max(0.f,.52f+vein*.67f+thin*.21f);
    float lane=bell((slide-.009f+.028f*v)/.076f);
    float shade=expf(-depth*(.64f*mist+.95f*bulge+2.94f*lane));
    float light=(6.f*mist+16.f*bulge+26.f*arm+16.f*core)
                *expf(.37f*w+.19f*thin+.4f*v)*shade;
    float dust=fractal(r*11.4f+V{1,3,23},6,.68f);
    float wisps=powf(sat(.22f+.33f*dust+.18f*v),2.8f);
    V gas=mix(blue,gold,.49f+.7f*colorShift-.22f*thin);
    float filaments=wisps*(12.f+35.f*mist+23.f*bulge)*(.21f+.81f*shade);
    // Warm hydrogen along the rims of the cold dust. The absorption
    // and reflection layers have independent scales and orientations.
    float rim=fractal(r*25.f+V{79,7,0},6,.72f);
    float cloud=fractal(V{d.x,d.y*1.45f,d.z}*5.4f+V{2,5,9},7,.72f);
    float veil=powf(sat(.24f+.32f*cloud-.12f*rim),3.f);
    float red=bell((vein+.34f*rim+.23f)/.22f)*sat(.28f+.6f*cloud)*mist;
    V background=V{3.f,4.f,6.f}*(.86f+.19f*w+.05f*dust+.17f*v);
    V color=background + tint*light + gas*filaments + V{28,6,3}*red
            + V{11,26,36}*(veil*expf(-.69f*depth));
    float stellar=.007f+.006f*mist+.0043f*light+.0022f*filaments;
    return {color,stellar};
}
std::vector<Sky> pixels(width*height);

void background(int start,int step) {
    for(int y=start;y<height;y+=step) {
        float lat=(height*.5f-y-.5f)*angle;
        for(int x=0;x<width;x++) {
            float lon=(x+.5f-width*.5f)*angle;
            V dir={sinf(lon)*cosf(lat),sinf(lat),-cosf(lon)*cosf(lat)};
            pixels[y*width+x]=sky(dir);
        }
    }
}

V temperature(float t) {
    return t<.47f ? mix({1,.65f,.4f},{1,.99f,.91f},t/.47f)
                  : mix({1,.99f,.91f},{.62f,.81f,1},(t-.47f)/.53f);
}
void glow(float x,float y,float sigma,V rgb) {
    float span=std::max(1.f,2.8f*sigma);
    for(int j=std::max(0,int(y-span));j<=std::min(height-1,int(y+span));j++){
        float scale=sinf((j+.5f)*angle);
        float outside=std::min(span/scale,width*.5f-1);
        float a=bell((j+.5f-y)/sigma);
        for(int i=int(x-outside);i<=int(x+outside);i++){
            float intensity=a*bell((i+.5f-x)*scale/sigma);
            pixels[j*width+(i&(width-1))].color+=rgb*intensity;
        }
    }
}
void star(float x,float y,float power,float temp) {
    // Only faint unresolved starlight belongs in the texture. Bright
    // point sources would turn into long bars at the Einstein ring.
    V color=temperature(temp)*std::min(18.f,.41f*power);
    float radius=.49f+.12f*rnd()+.00145f*power;
    glow(x,y,radius,color);
    if(power>32) glow(x,y,radius*2.5f,color*.085f);
    if(power>119) glow(x,y,radius*6.f,color*.021f);
}

// Foreshortened, dusty spiral disks with compact warm cores. Keep their
// angular extent small and let foreground clouds obscure the distant light.
void galaxy(float x, float y, float scale, float tilt, float roll, float power) {
    float phase=2*pi*rnd();
    float pitch=(rnd()<.5f ? -1 : 1)*(2.9f+3.f*rnd());
    float arms=rnd()<.8f ? 2.f : 3.f;
    float depth=7.f*rnd();
    for(int j=int(y-3*scale);j<int(y+3*scale);j++) {
        float ratio=sinf((j+.5f)*angle);
        for(int i=int(x-3*scale/ratio);i<int(x+3*scale/ratio);i++) {
            float dx=(i+.5f-x)*ratio/scale, dy=(j+.5f-y)/scale;
            float u=cosf(roll)*dx+sinf(roll)*dy;
            float v=(-sinf(roll)*dx+cosf(roll)*dy)/tilt;
            float r=sqrtf(u*u+v*v);
            float clump=fractal({u*3,v*3,depth},3,.63f);
            float w=phase+arms*atan2f(v,u)+pitch*logf(.16f+r)+.53f*clump;
            float spiral=powf(.5f+.5f*cosf(w),3);
            float dust=1-.72f*powf(.5f+.5f*cosf(w+.93f),5);
            float disk=expf(-1.85f*r)*(.57f+spiral)*expf(.42f*clump);
            float core=expf(-7.f*sqrtf(u*u+.45f*v*v));
            V color=V{.72f,.85f,1.f}*disk+V{1.f,.87f,.65f}*(2.1f*core);
            Sky &p=pixels[j*width+(i&(width-1))];
            p.color+=color*(power*dust*expf(-p.stellar*14.f));
        }
    }
}
void populate() {
    // Broken power law luminosity function. The dimmest points blend into
    // unresolved light at a distance, leaving individually visible giants.
    for(int y=0;y<height;y++) {
        float scale=sinf((y+.5f)*angle);
        for(int x=0;x<width;x++) {
            Sky &p=pixels[y*width+x];
            if(rnd()<p.stellar*scale) {
                float power=std::min(241.f,5.f*powf(rnd()+.001f,-.74f));
                star(x+rnd(),y+rnd(),power,rnd());
            }
        }
    }
    // Compact globular clusters and more diffuse young associations.
    for(int i=0;i<5200;i++) {
        float x=width*rnd(), y=acosf(2*rnd()-1)/angle;
        if(y<180 || y>height-180 || rnd()>pixels[int(y)*width+int(x)].stellar*1.8f) continue;
        bool young=rnd()<.66f;
        float radius=young ? 5.f+31.f*rnd() : 1.6f+5.7f*rnd();
        float heat=young ? .87f : .34f;
        float spread=1/sinf(y*angle);
        int count=young ? 80+180*rnd() : 65+110*rnd();
        glow(x,y,radius*1.3f,temperature(heat)*(young ? 5.f : 13.f));
        for(int j=0;j<count;j++) {
            float turn=rnd()*pi*2;
            float r=radius*sqrtf(1/(rnd()+.032f)-.96f);
            float energy=std::min(154.f,(young?8:5)*powf(rnd()+.008f,-.62f));
            star(x+cosf(turn)*r*spread,y+sinf(turn)*r,energy,heat+rnd()-.5f);
        }
    }
    galaxy(3752,1888,29.f,.39f,-.36f,60.f);
    galaxy(4633,2316,16.f,.20f,.65f,43.f);
    galaxy(1770,2680,51.f,.68f,-1.13f,79.f);
    galaxy(6211,1344,32.f,.29f,-.84f,65.f);
    for(int i=0;i<750;i++) {
        float x=width*rnd(), y=acosf(2*rnd()-1)/angle;
        float size=1.7f+13*powf(rnd(),6);
        if(y>100 && y<height-100)
            galaxy(x,y,size,.20f+.69f*rnd(),pi*rnd(),18.f+24*rnd());
    }
}
} // namespace

int main(int argc, char** argv) {
    if(argc!=2) { fprintf(stderr,"Usage: galaxy OUTPUT.webp\n"); return 1; }
    for(int i=0;i<256;i++) perm[i]=i;
    for(int i=255;i>0;i--) std::swap(perm[i],perm[rng()%(i+1)]);
    std::copy_n(perm,256,perm+256);
    int threads=std::max(1u,std::thread::hardware_concurrency());
    std::vector<std::thread> workers;
    for(int i=0;i<threads;i++) workers.emplace_back(background,i,threads);
    for(auto& w:workers) w.join();
    populate();
    std::vector<unsigned char> rgb;
    rgb.reserve(pixels.size()*3);
    for(auto p:pixels) {
        float dither=.5f+(rnd()-.5f)*.70f;
        for(auto c:{p.color.x,p.color.y,p.color.z})
            rgb.push_back(std::clamp(98.f*(1.f-expf(-c/83.f))+dither,0.f,255.f));
    }
    uint8_t *out=nullptr;
    size_t size=WebPEncodeRGB(rgb.data(),width,height,width*3,94,&out);
    FILE *file=fopen(argv[1],"wb");
    if(!size || !file || fwrite(out,1,size,file)!=size) return 1;
    WebPFree(out);
    return fclose(file);
}
