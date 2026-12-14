source "$(dirname -- "${BASH_SOURCE[0]}")/../shared/copy-remote-bashrc.bash" || exit 1
copy_remote_bashrc 'source /etc/network_turbo; '
