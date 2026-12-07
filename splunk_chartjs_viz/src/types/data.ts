export type SplunkSearchData = {
    /**
    [{ name: 'host' }, { name: 'count' }] or ['host', 'count']
    **/
    fields?: ({ name?: string } | string)[];
    rows?: string[][];
    columns?: string[][];
};
