chcon -t bin_t /localhome/janusgraph/Lomikel/src/sh/service/IJCLab/finkbrowser.sh
systemctl daemon-reload
systemctl restart finkbrowser
systemctl enable finkbrowser
journalctl -u finkbrowser -f
