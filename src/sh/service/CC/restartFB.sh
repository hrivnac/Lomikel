chcon -t bin_t /home/almalinux/Lomikel/src/sh/service/CC/finkbrowser.sh
systemctl daemon-reload
systemctl restart finkbrowser
systemctl enable finkbrowser
journalctl -u finkbrowser -f
