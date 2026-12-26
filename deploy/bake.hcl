# docker buildx bake -f deploy/bake.hcl
variable "IMAGE" { default = "smileos" }

target "api" {
  context    = "services/api"
  cache-from = ["type=gha,scope=api"]
}

target "web" {
  context    = "apps/web"
  cache-from = ["type=gha,scope=web"]
}

target "default" {
  context    = "apps/web"
  dockerfile = "../../deploy/Dockerfile"
  contexts   = { api = "target:api", web = "target:web" }
  tags       = [IMAGE]
}
