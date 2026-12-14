# scripts
# run history command
function rh() {
    local cmd
    cmd=$(history 1000 | cut -c 8- | fzf --tac)
    if [ -n "$cmd" ]; then
        echo "$cmd"
        eval "$cmd"
    fi
}

# find directory
function find_dir() {
    local base_dir="$1"
    find "$base_dir" -type d \
        -not \( -path "/mnt" -prune \) \
        -not \( -path "*/.git" -prune \) \
        -not \( -path "*/.pnpm-store" -prune \) \
        -not \( -path "*/node_modules" -prune \) \
        -not \( -path "*/__pycache__" -prune \) \
        -not \( -path "*/venv/lib" -prune \) \
        -not \( -path "*/target" -prune \) |
        fzf
}

# find file
function find_file() {
    local base_dir="$1"
    find "$base_dir" -maxdepth 1 -type f \
        -not \( -path "/mnt" -prune \) \
        -not \( -path "*/.git" -prune \) \
        -not \( -path "*/.pnpm-store" -prune \) \
        -not \( -path "*/node_modules" -prune \) \
        -not \( -path "*/__pycache__" -prune \) \
        -not \( -path "*/venv/lib" -prune \) \
        -not \( -path "*/target" -prune \) |
        fzf
}

# link
alias jl='cd $(find_dir .)'
alias hl='cd $(find_dir /)'
alias ls='ls -a'
alias cp="pwd | tr -d '\n' | clip"
alias c.="cd .."
alias c..="cd ../.."
alias c...="cd ../../.."

# nano
alias n='nano --tabsize=4 $(find_file .)'

# docker
alias dps='docker ps -a --format "{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Status}}"'

# history
export HISTCONTROL=ignoreboth
export HISTIGNORE="cd ..:cd -:rh:jl:hl:ls:cp:c.:c..:c...:cd:n:g:ga:gb:gcb:gck:ghp:gpc:gop:gf:gsp:gsa:gsl:gr:grc:grl:grn:dps:exit"
