/*
 * Draws the editor's effects on a server without a screen or a graphics card: one GLSL ES 3.00 fragment shader over
 * one picture, with Mesa's software renderer (EGL, no surface). One process lives as long as one video render.
 *
 *   fx <commands> <replies> <pixels> <bytes>
 *
 * `commands` and `replies` are FIFOs, `pixels` a file of `bytes` both sides see: the picture first, the drawn one
 * right after it. Pictures are RGBA with premultiplied alpha, top row first. Every command is a u32 'P' or 'D':
 *   'P' length text                                  a new program; they are numbered from 0
 *   'D' program width height outWidth outHeight mips floats  float...
 * Every answer is a u32 length and that many bytes of an error; 0 when it worked. It ends when `commands` closes.
 *
 * Build: gcc -O2 -Wall -Wextra -o fx fx.c -lEGL -lGLESv2     Needs: libegl1 libgles2 libgl1-mesa-dri
 */
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <GLES3/gl3.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>

#define MAX_PROGRAMS 512
#define MAX_SIDE 4096
#define MAX_FLOATS 256

static FILE *commands, *replies;
static GLuint programs[MAX_PROGRAMS];
static uint32_t count = 0;

static void answer(const char *error) {
  uint32_t size = error ? strlen(error) : 0;
  if (fwrite(&size, 4, 1, replies) != 1 || fwrite(error ? error : "", 1, size, replies) != size || fflush(replies)) exit(1);
}
static void die(const char *why) { answer(why); exit(1); }
static void need(void *to, size_t n) { if (fread(to, 1, n, commands) != n) exit(0); }

static const char *VERTEX =
  "#version 300 es\nout vec2 vUv;\nvoid main() {\n"
  "  vUv = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));\n  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);\n}\n";

static GLuint compile(GLenum kind, const char *text, char *log, GLsizei max) {
  GLuint shader = glCreateShader(kind);
  GLint ok;
  glShaderSource(shader, 1, &text, NULL);
  glCompileShader(shader);
  glGetShaderiv(shader, GL_COMPILE_STATUS, &ok);
  if (ok) return shader;
  glGetShaderInfoLog(shader, max, NULL, log);
  return 0;
}

static void addProgram(void) {
  uint32_t length;
  char log[2048] = "no log";
  need(&length, 4);
  if (length > 1 << 20 || count == MAX_PROGRAMS) die("program too large");
  char *text = malloc(length + 1);
  if (!text) die("no memory");
  need(text, length);
  text[length] = 0;
  GLuint vertex = compile(GL_VERTEX_SHADER, VERTEX, log, sizeof log), fragment = vertex ? compile(GL_FRAGMENT_SHADER, text, log, sizeof log) : 0;
  free(text);
  if (!fragment) die(log);
  GLuint program = glCreateProgram();
  GLint ok;
  glAttachShader(program, vertex);
  glAttachShader(program, fragment);
  glLinkProgram(program);
  glGetProgramiv(program, GL_LINK_STATUS, &ok);
  if (!ok) { glGetProgramInfoLog(program, sizeof log, NULL, log); die(log); }
  glDeleteShader(vertex);
  glDeleteShader(fragment);
  programs[count++] = program;
  answer(NULL);
}

static GLuint texture(GLenum unit) {
  GLuint name;
  glGenTextures(1, &name);
  glActiveTexture(unit);
  glBindTexture(GL_TEXTURE_2D, name);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  return name;
}

int main(int argc, char **argv) {
  if (argc != 5) return 2;
  size_t bytes = strtoull(argv[4], NULL, 10);
  int file = open(argv[3], O_RDWR);
  commands = fopen(argv[1], "rb");
  replies = fopen(argv[2], "wb");
  if (file < 0 || !commands || !replies) return 2;
  uint8_t *pixels = mmap(NULL, bytes, PROT_READ | PROT_WRITE, MAP_SHARED, file, 0);
  if (pixels == MAP_FAILED) die("no shared memory");

  PFNEGLGETPLATFORMDISPLAYEXTPROC platform = (PFNEGLGETPLATFORMDISPLAYEXTPROC)eglGetProcAddress("eglGetPlatformDisplayEXT");
  EGLDisplay display = platform ? platform(EGL_PLATFORM_SURFACELESS_MESA, EGL_DEFAULT_DISPLAY, NULL) : EGL_NO_DISPLAY;
  if (display == EGL_NO_DISPLAY || !eglInitialize(display, NULL, NULL) || !eglBindAPI(EGL_OPENGL_ES_API)) die("no EGL");
  const EGLint want[] = {EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT, EGL_SURFACE_TYPE, 0, EGL_NONE}, version[] = {EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE};
  EGLConfig config;
  EGLint found = 0;
  if (!eglChooseConfig(display, want, &config, 1, &found) || !found) die("no EGL config");
  EGLContext context = eglCreateContext(display, config, EGL_NO_CONTEXT, version);
  if (!eglMakeCurrent(display, EGL_NO_SURFACE, EGL_NO_SURFACE, context)) die("no OpenGL ES 3");

  GLuint array, frame, target = texture(GL_TEXTURE1), picture = texture(GL_TEXTURE0);
  glGenVertexArrays(1, &array);
  glBindVertexArray(array);
  glGenFramebuffers(1, &frame);
  glBindFramebuffer(GL_FRAMEBUFFER, frame);
  uint32_t width = 0, height = 0, outWidth = 0, outHeight = 0;
  float values[MAX_FLOATS];
  answer(NULL);

  for (uint32_t what;;) {
    need(&what, 4);
    if (what == 'P') { addProgram(); continue; }
    if (what != 'D') die("unknown command");
    uint32_t d[7];
    need(d, sizeof d);
    uint32_t w = d[1], h = d[2], ow = d[3], oh = d[4];
    if (d[0] >= count || !w || !h || !ow || !oh || w > MAX_SIDE || h > MAX_SIDE || ow > MAX_SIDE || oh > MAX_SIDE || d[6] > MAX_FLOATS || d[6] % 4) die("bad drawing");
    need(values, d[6] * sizeof(float));
    size_t size = (size_t)w * h * 4;
    if (size + (size_t)ow * oh * 4 > bytes) die("picture too large");
    if (ow != outWidth || oh != outHeight) {
      outWidth = ow; outHeight = oh;
      glActiveTexture(GL_TEXTURE1);
      glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, ow, oh, 0, GL_RGBA, GL_UNSIGNED_BYTE, NULL);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
      glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, target, 0);
      if (glCheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) die("no framebuffer");
      glViewport(0, 0, ow, oh);
    }
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D, picture);
    if (w != width || h != height) {
      width = w; height = h;
      glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, w, h, 0, GL_RGBA, GL_UNSIGNED_BYTE, pixels);
    } else glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, w, h, GL_RGBA, GL_UNSIGNED_BYTE, pixels);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, d[5] ? GL_LINEAR_MIPMAP_LINEAR : GL_LINEAR);
    if (d[5]) glGenerateMipmap(GL_TEXTURE_2D);
    glUseProgram(programs[d[0]]);
    glUniform1i(glGetUniformLocation(programs[d[0]], "tex"), 0);
    glUniform4fv(glGetUniformLocation(programs[d[0]], "u"), d[6] / 4, values);
    glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
    glReadPixels(0, 0, ow, oh, GL_RGBA, GL_UNSIGNED_BYTE, pixels + size);
    if (glGetError() != GL_NO_ERROR) die("drawing failed");
    answer(NULL);
  }
}
