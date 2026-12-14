copy_remote_bashrc() {
    local profile
    profile=$(<"${BASH_SOURCE[0]%/*}/remote.bashrc") || return 1
    if [[ -z $profile ]]; then
        echo 'Empty remote Bash profile' >&2
        return 1
    fi

    # Quote the profile as one Bash word so only the remote shell parses its contents.
    # Command substitution strips the final newline. Restore it before quoting.
    printf '%ssource <(printf %%s %q)\n' "${1-}" "$profile"$'\n' | clip
}
