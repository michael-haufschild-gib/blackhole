// c++ -O3 -std=c++17 -pthread tools/vapor.cpp -o /tmp/vapor
// /tmp/vapor public/vapor.bin
//
// A 128^3 periodic RGBA8 volume, X contiguous then Y then Z. RGB contain
// independent curl-advected gases, alpha holds thin bright filament fronts.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <thread>
#include <vector>

namespace {
constexpr int side=128, voxels=side*side*side;
struct V {
    float x,y,z;
    V operator+(V b) const { return {x+b.x,y+b.y,z+b.z}; }
    V operator-(V b) const { return {x-b.x,y-b.y,z-b.z}; }
    V operator*(float s) const { return {x*s,y*s,z*s}; }
};
float dot(V a,V b){ return a.x*b.x+a.y*b.y+a.z*b.z; }
float sq(float x){ return x*x; }
V directions[256];
V gradient(int x,int y,int z,int seed) {
    unsigned h=x*0x1f123bb5u+y*0x97a88f05u+z*0x64df4835u+seed*0x7f4a7c15u;
    h=(h^(h>>16))*0x7feb352du;
    h=(h^(h>>15))*0x846ca68bu;
    return directions[h>>24];
}

// Evaluate a noise potential and its three partial derivatives together.
struct Jet { float value; V grad; };
Jet mix(Jet a,Jet b,float t,V axis) {
    float s=t*t*t*(t*(6*t-15)+10);
    return {a.value+s*(b.value-a.value),
            a.grad+(b.grad-a.grad)*s+axis*((b.value-a.value)*30*sq(t*(1-t)))};
}
Jet noise(V p,int n,int seed) {
    // Wrap the lattice, including the neighbor on the far side of each
    // cell. All octave frequencies are integral for exact tiling in XYZ.
    V q=p*float(n)+V{.7347f,.3261f,.5632f}*float(seed);
    V base={floorf(q.x),floorf(q.y),floorf(q.z)};
    V t=q-base;
    int x=int(base.x+n)%n,y=int(base.y+n)%n,z=int(base.z+n)%n;
    auto corner=[&](int i,int j,int k) {
        V g=gradient((x+i)%n,(y+j)%n,(z+k)%n,seed);
        return Jet{dot(g,t-V{float(i),float(j),float(k)}),g};
    };
    auto line=[&](int j,int k) {
        return mix(corner(0,j,k),corner(1,j,k),t.x,{1,0,0});
    };
    auto plane=[&](int k) {
        return mix(line(0,k),line(1,k),t.y,{0,1,0});
    };
    return mix(plane(0),plane(1),t.z,{0,0,1});
}
V curl(V p,int n,int seed) {
    V a=noise(p,n,seed).grad,b=noise(p,n,seed+1).grad,c=noise(p,n,seed+2).grad;
    return {c.y-b.z,a.z-c.x,b.x-a.y};
}
V advect(V p,int n,int seed,float amount,int steps) {
    float dt=amount/(n*steps);
    for(int i=0;i<steps;i++) {
        V mid=p+curl(p,n,seed)*(.5f*dt);
        p=p+curl(mid,n,seed)*dt;
    }
    return p;
}
float density(V p,int channel) {
    int seed=channel*29+1;
    // Trace through small vortices first, introducing successively coarser
    // structures as we go. This lets the wisps keep their voxel-scale detail.
    float grain=noise(p,64,seed).value;
    p=advect(p,31,seed+1,.064f,1);
    float vapor=noise(p,33,seed+4).value;
    p=advect(p,15,seed+5,.117f,2);
    float whorl=noise(p,17,seed+8).value;
    p=advect(p,7,seed+9,.182f,3);
    float cloud=noise(p,8,seed+12).value;
    float base=noise(p,4,seed+13).value;
    if(channel==3) {
        // Fold each octave about its zero surface to get irregular sheets.
        auto front=[](float v){return expf(-sq(10.f*v));};
        return front(whorl+.32f*vapor)+.81f*front(vapor+.26f*grain)
            +.55f*front(cloud+.4f*whorl)+.43f*front(grain);
    }
    return base+.83f*cloud+.68f*whorl+.53f*vapor+.34f*grain;
}
std::vector<float> field(voxels*4);
void render(int start,int step) {
    for(int z=start;z<side;z+=step) for(int y=0;y<side;y++) for(int x=0;x<side;x++) {
        V p={(x+.5f)/side,(y+.5f)/side,(z+.5f)/side};
        int index=((z*side+y)*side+x)*4;
        for(int c=0;c<4;c++) field[index+c]=density(p,c);
    }
}
} // namespace

int main(int argc,char** argv) {
    if(argc!=2) { fprintf(stderr,"Usage: vapor OUTPUT.bin\n"); return 1; }
    // Equal-area sampling of directions on a Fibonacci sphere.
    for(int i=0;i<256;i++) {
        float angle=i*2.39996323f,z=(i+.5f)/128-1;
        float r=sqrtf(1-z*z);
        directions[i]={r*cosf(angle),r*sinf(angle),z};
    }
    int threads=std::max(1u,std::thread::hardware_concurrency());
    std::vector<std::thread> workers;
    for(int i=0;i<threads;i++) workers.emplace_back(render,i,threads);
    for(auto& w:workers) w.join();
    std::vector<uint8_t> bytes(field.size());
    for(int c=0;c<4;c++) {
        double sum=0,sum2=0;
        for(int i=c;i<voxels*4;i+=4) {
            sum+=field[i];
            sum2+=sq(field[i]);
        }
        float mean=sum/voxels;
        float sigma=sqrt(sum2/voxels-mean*mean);
        for(int i=c;i<voxels*4;i+=4) {
            float v=.5f+.181f*(field[i]-mean)/sigma;
            bytes[i]=std::clamp(255*v+.5f,0.f,255.f);
        }
    }
    FILE* file=fopen(argv[1],"wb");
    if(!file || fwrite(bytes.data(),1,bytes.size(),file)!=bytes.size()) return 1;
    return fclose(file);
}
